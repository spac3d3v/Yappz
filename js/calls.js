window.addEventListener("yappz:ready", () => {
  const { state, run, toast, byId, avatarUrl } = window.App;
  const $ = (s) => document.querySelector(s);
  const uid = state.me.id;
  const MAX_PEERS = 5;
  let call = null;
  let sendQueue = Promise.resolve();

  function signal(to, kind, extra = {}, current = call) {
    const payload = { call: current?.id, room: current?.room ?? null, ...extra };
    sendQueue = sendQueue
      .then(() => run(sb.from("signals").insert({ sender_id: uid, recipient_id: to, kind, payload })))
      .catch(() => {});
    return sendQueue;
  }

  const person = (id) => {
    if (id === uid) return state.me;
    return byId(id) || window.App.spaceMember?.(id) || { display_name: "Someone", avatar_path: null };
  };

  const myState = () => ({
    muted: !!(state.muted || call?.micOff),
    camera: !!call?.camera,
    screen: !!call?.screen
  });
  const tellState = () => call?.peers.forEach((_, id) => signal(id, "state", myState()));

  function tile(id) {
    let el = $('#callGrid [data-peer="' + id + '"]');
    if (el) return el;
    el = document.createElement("div");
    el.className = "tile";
    el.dataset.peer = id;
    el.innerHTML = '<img class="tile-face" alt="" /><video autoplay playsinline muted></video><span class="tile-name"></span><span class="tile-muted" hidden>Muted</span>';
    el.querySelector("img").src = avatarUrl(person(id).avatar_path, id);
    el.querySelector(".tile-name").textContent = id === uid ? "You" : person(id).display_name;
    el.onclick = () => {
      if (!call) return;
      call.focus = call.focus === id ? null : id;
      layout();
    };
    $("#callGrid").append(el);
    return el;
  }

  function layout() {
    if (!call) return;
    const tiles = [...$("#callGrid").children];
    const sharing = tiles.find((t) => t.classList.contains("screen"));
    const chosen = tiles.find((t) => t.dataset.peer === call.focus) || sharing;
    tiles.forEach((t) => t.classList.toggle("main-tile", t === chosen));
    $("#callGrid").classList.toggle("stage", !!chosen && tiles.length > 1);
    $("#callGrid").dataset.count = tiles.length;
  }

  function paint(id, info) {
    const el = tile(id);
    el.classList.toggle("has-video", !!(info.camera || info.screen));
    el.classList.toggle("screen", !!info.screen);
    el.classList.toggle("mirror", id === uid && !info.screen);
    el.querySelector(".tile-muted").hidden = !info.muted;
    layout();
  }

  function paintSelf() {
    if (!call?.local) return;
    const video = tile(uid).querySelector("video");
    const track = call.screen?.getVideoTracks()[0] || call.camera;
    video.srcObject = track ? new MediaStream([track]) : null;
    paint(uid, myState());
    $("#callMic").classList.toggle("off", myState().muted);
    $("#callCam").classList.toggle("off", !call.camera);
    $("#callScreen").classList.toggle("live", !!call.screen);
  }

  function open(text, ringing) {
    $("#call").hidden = false;
    $("#call").classList.remove("mini");
    $("#callName").textContent = call.title;
    $("#callState").textContent = text;
    $("#callAccept").hidden = !ringing;
    ["#callMic", "#callCam", "#callScreen", "#callMin", "#callFull"].forEach((s) => ($(s).hidden = ringing));
    if (!navigator.mediaDevices?.getDisplayMedia) $("#callScreen").hidden = true;
    window.dispatchEvent(new CustomEvent("yappz:ring", { detail: ringing ? call.title : "" }));
  }

  function end(tell = true) {
    if (!call) return;
    const c = call;
    if (tell) [...new Set([...c.peers.keys(), ...c.targets])].forEach((id) => signal(id, "end", {}, c));
    call = null;
    clearTimeout(c.timer);
    c.peers.forEach((p) => {
      p.pc.close();
      p.audio.remove();
    });
    c.local?.getTracks().forEach((t) => t.stop());
    c.camera?.stop();
    c.screen?.getTracks().forEach((t) => t.stop());
    c.mix?.close();
    $("#callGrid").replaceChildren();
    $("#call").hidden = true;
    $("#callUnmute").hidden = true;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    window.dispatchEvent(new CustomEvent("yappz:ring", { detail: "" }));
  }

  function dropPeer(id) {
    const p = call?.peers.get(id);
    if (p) {
      p.pc.close();
      p.audio.remove();
      call.peers.delete(id);
    }
    $('#callGrid [data-peer="' + id + '"]')?.remove();
    layout();
  }

  function applyVoice() {
    if (!call) return;
    const output = state.settings.prefs.audiooutput;
    call.peers.forEach((p) => {
      p.audio.muted = state.deafened;
      if (p.audio.setSinkId) p.audio.setSinkId(output || "").catch(() => {});
    });
    const mic = call.local?.getAudioTracks()[0];
    if (mic) mic.enabled = !(state.muted || call.micOff);
  }

  const playAll = () => {
    $("#callUnmute").hidden = true;
    call?.peers.forEach((p) => p.audio.play().catch(() => ($("#callUnmute").hidden = false)));
  };

  async function media(video) {
    const id = state.settings.prefs.audioinput;
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(id && { deviceId: { ideal: id } }) };
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio, video });
    } catch (err) {
      if (!video) throw err;
      stream = await navigator.mediaDevices.getUserMedia({ audio });
      toast("No camera available, joining with audio.");
    }
    const camera = stream.getVideoTracks()[0];
    if (camera) stream.removeTrack(camera);
    return { local: stream, camera };
  }

  const outgoing = (kind) => {
    if (kind === "audio") return call.mixTrack || call.local.getAudioTracks()[0] || null;
    return call.screen?.getVideoTracks()[0] || call.camera || null;
  };
  const replace = (kind) => Promise.all([...call.peers.values()].map((p) => p.senders[kind]?.replaceTrack(outgoing(kind))));

  function makePeer(id) {
    dropPeer(id);
    const current = call;
    const pc = new RTCPeerConnection({ iceServers: window.YAPPZ.iceServers || [{ urls: "stun:stun.l.google.com:19302" }] });
    const audio = document.createElement("audio");
    audio.autoplay = true;
    $("#call").append(audio);
    const p = { pc, audio, senders: {}, ice: [], described: false, outbox: [] };
    current.peers.set(id, p);
    const video = tile(id).querySelector("video");
    pc.ontrack = (e) => {
      const stream = new MediaStream([e.track]);
      if (e.track.kind === "audio") {
        audio.srcObject = stream;
        applyVoice();
        playAll();
      } else {
        video.srcObject = stream;
        video.play().catch(() => {});
      }
    };
    pc.onicecandidate = (e) => {
      if (!e.candidate) return;
      if (p.described) signal(id, "ice", { candidate: e.candidate.toJSON() });
      else p.outbox.push(e.candidate.toJSON());
    };
    pc.onconnectionstatechange = () => {
      if (call !== current || current.peers.get(id) !== p) return;
      if (pc.connectionState === "connected") {
        clearTimeout(current.timer);
        $("#callState").textContent = "Connected";
        tellState();
      }
      if (pc.connectionState === "failed") {
        toast("Couldn't connect to " + person(id).display_name + ". Some networks block direct calls.");
        current.room ? dropPeer(id) : end();
      }
    };
    layout();
    return p;
  }

  function described(id, p) {
    p.described = true;
    p.outbox.splice(0).forEach((candidate) => signal(id, "ice", { candidate }));
  }

  async function addIce(p) {
    while (p.pc.remoteDescription && p.ice.length) await p.pc.addIceCandidate(p.ice.shift()).catch(() => {});
  }

  async function offerTo(id) {
    if (call.peers.size >= MAX_PEERS && !call.peers.has(id)) return toast("The call is full.");
    const p = makePeer(id);
    for (const kind of ["audio", "video"]) {
      const t = p.pc.addTransceiver(outgoing(kind) || kind, { direction: "sendrecv" });
      p.senders[kind] = t.sender;
    }
    await p.pc.setLocalDescription(await p.pc.createOffer());
    signal(id, "offer", { sdp: p.pc.localDescription.sdp });
    described(id, p);
  }

  async function answerTo(id, sdp, early) {
    const p = makePeer(id);
    p.ice.push(...early);
    await p.pc.setRemoteDescription({ type: "offer", sdp });
    for (const t of p.pc.getTransceivers()) {
      const kind = t.receiver.track.kind;
      t.direction = "sendrecv";
      p.senders[kind] = t.sender;
      await t.sender.replaceTrack(outgoing(kind));
    }
    await p.pc.setLocalDescription(await p.pc.createAnswer());
    signal(id, "answer", { sdp: p.pc.localDescription.sdp });
    described(id, p);
    await addIce(p);
  }

  async function begin({ targets, room, title, video }) {
    if (call) return toast("You're already in a call.");
    if (!targets.length) return toast("There's nobody to call yet.");
    const c = (call = { id: crypto.randomUUID(), room, title, video, targets, peers: new Map(), early: new Map(), ringing: false });
    open("Calling…", false);
    try {
      Object.assign(c, await media(video));
    } catch (err) {
      toast(err.name === "NotAllowedError" ? "Allow the microphone to make calls." : "Couldn't start the call.");
      return end(false);
    }
    if (call !== c) return;
    paintSelf();
    applyVoice();
    targets.forEach((id) => signal(id, "ring", { video }));
    c.timer = setTimeout(() => {
      if (call === c && !c.peers.size) {
        toast("No answer.");
        end();
      }
    }, 45000);
  }

  async function hangout(space, channel) {
    if (call) return toast("You're already in a call.");
    const targets = space.members.map((m) => m.id).filter((id) => id !== uid);
    const id = "h" + channel.id;
    const c = (call = { id, room: space.id, hangout: true, title: channel.name + " in " + space.name, targets, peers: new Map(), early: new Map(), ringing: false });
    open("Waiting for others to drop in", false);
    try {
      Object.assign(c, await media(false));
    } catch {
      toast("Allow the microphone to talk.");
      return end(false);
    }
    if (call !== c) return;
    paintSelf();
    applyVoice();
    targets.forEach((to) => signal(to, "join"));
  }

  async function accept() {
    const c = call;
    if (!c?.ringing) return;
    c.ringing = false;
    clearTimeout(c.timer);
    open("Connecting…", false);
    try {
      Object.assign(c, await media(c.video));
    } catch {
      toast("Allow the microphone to join the call.");
      return end();
    }
    if (call !== c) return;
    paintSelf();
    applyVoice();
    c.targets.forEach((id) => signal(id, "join"));
    c.timer = setTimeout(() => {
      if (call === c && !c.peers.size) {
        toast("The call has ended.");
        end();
      }
    }, 20000);
  }

  function ring(from, data) {
    const space = data.room ? window.App.spaceById?.(data.room) : null;
    const allowed = data.room ? space?.kind === "group" && space.members.some((m) => m.id === from) : byId(from)?.relation === "friend";
    if (!allowed) return;
    if (call) {
      if (!call.room || call.room !== data.room) return signal(from, "end", { call: data.call, busy: true });
      if (call.ringing) return;
      if (data.existing) {
        call.id = data.call;
        return signal(from, "join");
      }
      return signal(from, "ring", { existing: true });
    }
    call = {
      id: data.call,
      from,
      room: data.room,
      title: space ? space.name : person(from).display_name,
      video: !!data.video,
      targets: space ? space.members.map((m) => m.id).filter((id) => id !== uid) : [from],
      peers: new Map(),
      early: new Map(),
      ringing: true
    };
    const c = call;
    c.timer = setTimeout(() => call === c && end(false), 45000);
    open(data.video ? "Incoming video call" : "Incoming voice call", true);
  }

  async function onSignal({ new: s }) {
    if (s.recipient_id !== uid || Date.now() - new Date(s.created_at) > 60000) return;
    const data = s.payload || {};
    const from = s.sender_id;
    if (s.kind === "ring") return ring(from, data);
    const c = call;
    if (!c || data.call !== c.id || !c.targets.includes(from)) return;
    if (s.kind === "end") {
      if (c.ringing) return from === c.from ? end(false) : undefined;
      dropPeer(from);
      if (!c.hangout && (!c.room || (data.busy && c.targets.length === 1) || (c.hadPeer && !c.peers.size))) end(false);
      return;
    }
    if (c.ringing || !c.local) return;
    if (s.kind === "join") {
      c.hadPeer = true;
      return offerTo(from);
    }
    if (s.kind === "offer") {
      const mine = c.peers.get(from);
      if (mine?.pc.signalingState === "have-local-offer" && uid > from) return;
      c.hadPeer = true;
      const early = c.early.get(from) || [];
      c.early.delete(from);
      return answerTo(from, data.sdp, early);
    }
    const p = c.peers.get(from);
    if (s.kind === "ice") {
      if (!p) return c.early.set(from, [...(c.early.get(from) || []), data.candidate]);
      p.ice.push(data.candidate);
      return addIce(p);
    }
    if (!p) return;
    if (s.kind === "answer" && p.pc.signalingState === "have-local-offer") {
      await p.pc.setRemoteDescription({ type: "answer", sdp: data.sdp });
      await addIce(p);
    }
    if (s.kind === "state") paint(from, data);
  }

  let queue = Promise.resolve();
  sb.channel("calls-" + uid)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "signals", filter: "recipient_id=eq." + uid },
      (payload) => (queue = queue.then(() => onSignal(payload)).catch(() => {})))
    .subscribe();

  const direct = (video) => {
    const friend = byId(state.dm);
    if (friend) begin({ targets: [friend.id], room: null, title: friend.display_name, video });
  };
  $("#voiceCall").onclick = () => direct(false);
  $("#videoCall").onclick = () => direct(true);
  window.App.hangout = hangout;
  window.App.groupCall = (space, video) =>
    begin({ targets: space.members.map((m) => m.id).filter((id) => id !== uid), room: space.id, title: space.name, video });

  $("#callAccept").onclick = accept;
  $("#callEnd").onclick = () => end();
  $("#callUnmute").onclick = playAll;
  $("#callMin").onclick = () => $("#call").classList.toggle("mini");
  $("#callFull").onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else $("#call").requestFullscreen?.().catch(() => {});
  };
  window.addEventListener("yappz:voice", () => {
    applyVoice();
    if (!call?.local) return;
    paintSelf();
    tellState();
  });
  window.addEventListener("pagehide", () => end());

  $("#callMic").onclick = () => {
    if (!call) return;
    call.micOff = !call.micOff;
    applyVoice();
    paintSelf();
    tellState();
  };

  $("#callCam").onclick = async () => {
    const c = call;
    if (!c?.local) return;
    if (c.camera) {
      c.camera.stop();
      c.camera = null;
    } else {
      try {
        const track = (await navigator.mediaDevices.getUserMedia({ video: true })).getVideoTracks()[0];
        if (call !== c) return track.stop();
        c.camera = track;
      } catch {
        return toast("Allow the camera first.");
      }
    }
    await replace("video");
    paintSelf();
    tellState();
  };

  async function stopScreen(c) {
    c.screen?.getTracks().forEach((t) => t.stop());
    c.screen = null;
    c.mix?.close();
    c.mix = c.mixTrack = null;
    if (call !== c) return;
    await replace("video");
    await replace("audio");
    paintSelf();
    tellState();
  }

  $("#callScreen").onclick = async () => {
    const c = call;
    if (!c?.local) return;
    if (c.screen) return stopScreen(c);
    let shared;
    try {
      shared = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    } catch {
      return;
    }
    if (call !== c) return shared.getTracks().forEach((t) => t.stop());
    c.screen = shared;
    shared.getVideoTracks()[0].onended = () => stopScreen(c);
    if (shared.getAudioTracks().length) {
      c.mix = new AudioContext();
      const out = c.mix.createMediaStreamDestination();
      c.mix.createMediaStreamSource(c.local).connect(out);
      c.mix.createMediaStreamSource(new MediaStream(shared.getAudioTracks())).connect(out);
      c.mixTrack = out.stream.getAudioTracks()[0];
      await replace("audio");
    }
    await replace("video");
    call.focus = null;
    paintSelf();
    tellState();
  };
});
