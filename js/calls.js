window.addEventListener("yappz:ready", () => {
  const { state, run, toast, byId } = window.App;
  const $ = (s) => document.querySelector(s);
  const uid = state.me.id;
  let call = null; 

  const signal = (to, kind, payload = {}) => run(sb.from("signals").insert({ sender_id: uid, recipient_id: to, kind, payload }));
  const audio = $("#remoteAudio");

  function applyVoice() {
    audio.muted = state.deafened;
    const output = state.settings.prefs.audiooutput;
    if (audio.setSinkId) audio.setSinkId(output || "").catch(() => {});
    const track = call?.local?.getAudioTracks()[0];
    if (track) track.enabled = !(state.muted || call.micOff);
    $("#callMic").classList.toggle("off", !!(state.muted || call?.micOff));
  }
  const playRemote = () => audio.play().then(() => ($("#callUnmute").hidden = true), () => ($("#callUnmute").hidden = false));
  $("#callUnmute").onclick = playRemote;
  window.addEventListener("yappz:voice", applyVoice);

  function flushIce(c) {
    c.described = true;
    c.outbox.splice(0).forEach((candidate) => signal(c.peer, "ice", candidate).catch(() => {}));
  }

  function show(text, ringing) {
    window.dispatchEvent(new CustomEvent("yappz:ring", { detail: ringing ? byId(call.peer)?.display_name || "Friend" : "" }));
    $("#call").hidden = false;
    $("#callName").textContent = byId(call.peer)?.display_name || "Friend";
    $("#callState").textContent = text;
    $("#callAccept").hidden = !ringing;
    ["#callMic", "#callCam", "#callScreen"].forEach((s) => ($(s).hidden = ringing));
    $("#callScreen").hidden = ringing || !navigator.mediaDevices?.getDisplayMedia;
  }

  function end(tell = true) {
    if (!call) return;
    const c = call;
    call = null;
    clearTimeout(c.timer);
    c.local?.getTracks().forEach((t) => t.stop());
    c.screen?.getTracks().forEach((t) => t.stop());
    c.pc?.close();
    c.mix?.close();
    $("#remoteVideo").srcObject = $("#localVideo").srcObject = audio.srcObject = null;
    $("#callUnmute").hidden = true;
    $("#call").hidden = true;
    window.dispatchEvent(new CustomEvent("yappz:ring", { detail: "" }));
    if (tell) signal(c.peer, "end").catch(() => {});
  }

  async function media(video) {
    const id = state.settings.prefs.audioinput;
    const local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(id && { deviceId: { ideal: id } }) }, video });
    return local;
  }

  function connect(c) {
    c.pc = new RTCPeerConnection({ iceServers: window.YAPPZ.iceServers || [{ urls: "stun:stun.l.google.com:19302" }] });
    c.outbox = [];
    const remoteAudio = new MediaStream(), remoteVideo = new MediaStream();
    c.pc.ontrack = (e) => {
      if (e.track.kind === "audio") {
        remoteAudio.addTrack(e.track);
        audio.srcObject = remoteAudio;
        applyVoice();
        playRemote();
      } else {
        remoteVideo.addTrack(e.track);
        $("#remoteVideo").srcObject = remoteVideo;
        $("#remoteVideo").play().catch(() => {});
      }
    };
    c.pc.onicecandidate = (e) => {
      if (!e.candidate) return;
      if (c.described) signal(c.peer, "ice", e.candidate.toJSON()).catch(() => {});
      else c.outbox.push(e.candidate.toJSON());
    };
    c.pc.onconnectionstatechange = () => {
      if (call !== c) return;
      if (c.pc.connectionState === "connected") { clearTimeout(c.timer); $("#callState").textContent = "Connected"; }
      if (c.pc.connectionState === "failed") { toast("Couldn't connect. Some networks block direct calls."); end(); }
    };
  }

  const sender = (c, kind) => c.pc.getTransceivers().find((t) => t.receiver.track.kind === kind).sender;

  async function start(video) {
    if (call || !state.dm) return;
    const c = (call = { peer: state.dm, ice: [] });
    show("Calling…");
    try {
      c.local = await media(video);
      if (call !== c) return c.local.getTracks().forEach((t) => t.stop());
      connect(c);
      c.pc.addTransceiver(c.local.getAudioTracks()[0], { direction: "sendrecv", streams: [c.local] });
      c.pc.addTransceiver(c.local.getVideoTracks()[0] || "video", { direction: "sendrecv", streams: [c.local] });
      $("#localVideo").srcObject = c.local;
      await c.pc.setLocalDescription(await c.pc.createOffer());
      await signal(c.peer, "offer", { sdp: c.pc.localDescription.sdp, video });
      flushIce(c);
      applyVoice();
      c.timer = setTimeout(() => { toast("No answer."); end(); }, 45000);
    } catch (e) {
      toast(e.name === "NotAllowedError" ? "Allow the microphone to make calls." : "Couldn't start the call.");
      end(false);
    }
  }

  async function addIce(c) {
    while (c.pc?.remoteDescription && c.ice.length) await c.pc.addIceCandidate(c.ice.shift()).catch(() => {});
  }

  async function accept() {
    const c = call;
    show("Connecting…");
    try {
      c.local = await media(c.video);
      if (call !== c) return c.local.getTracks().forEach((t) => t.stop());
      connect(c);
      await c.pc.setRemoteDescription({ type: "offer", sdp: c.offer });
      for (const kind of ["audio", "video"]) {
        const t = c.pc.getTransceivers().find((x) => x.receiver.track.kind === kind);
        t.direction = "sendrecv";
        const track = c.local.getTracks().find((x) => x.kind === kind);
        if (track) await t.sender.replaceTrack(track);
      }
      $("#localVideo").srcObject = c.local;
      await c.pc.setLocalDescription(await c.pc.createAnswer());
      await signal(c.peer, "answer", { sdp: c.pc.localDescription.sdp });
      flushIce(c);
      applyVoice();
      await addIce(c);
    } catch {
      toast("Couldn't join the call.");
      end();
    }
  }

  async function onSignal({ new: s }) {
    if (s.recipient_id !== uid) return;
    if (s.kind === "offer") {
      if (call) return signal(s.sender_id, "end");
      if (byId(s.sender_id)?.relation !== "friend") return;
      call = { peer: s.sender_id, offer: s.payload.sdp, video: !!s.payload.video, ice: [] };
      call.timer = setTimeout(() => end(false), 45000);
      return show(call.video ? "Incoming video call" : "Incoming voice call", true);
    }
    const c = call;
    if (!c || s.sender_id !== c.peer) return;
    if (s.kind === "end") return end(false);
    if (s.kind === "answer" && c.pc) await c.pc.setRemoteDescription({ type: "answer", sdp: s.payload.sdp });
    if (s.kind === "ice") c.ice.push(s.payload);
    await addIce(c);
  }

  let queue = Promise.resolve();
  sb.channel("calls-" + uid)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "signals", filter: "recipient_id=eq." + uid },
      (p) => (queue = queue.then(() => onSignal(p)).catch(() => {})))
    .subscribe();

  $("#voiceCall").onclick = () => start(false);
  $("#videoCall").onclick = () => start(true);
  $("#callAccept").onclick = accept;
  $("#callEnd").onclick = () => end();
  window.addEventListener("pagehide", () => end());

  $("#callMic").onclick = () => {
    if (!call) return;
    call.micOff = !call.micOff;
    applyVoice();
  };
  $("#callCam").onclick = async () => {
    const c = call;
    if (!c?.pc || !c.local) return;
    let t = c.local.getVideoTracks()[0];
    if (t) { t.stop(); c.local.removeTrack(t); t = null; }
    else {
      try { t = (await navigator.mediaDevices.getUserMedia({ video: true })).getVideoTracks()[0]; }
      catch { return toast("Allow the camera first."); }
      if (call !== c) return t.stop();
      c.local.addTrack(t);
    }
    if (!c.screen) await sender(c, "video").replaceTrack(t);
    $("#localVideo").srcObject = c.local;
  };
  async function stopScreen(c) {
    c.screen?.getTracks().forEach((t) => t.stop());
    c.screen = null;
    c.mix?.close();
    c.mix = null;
    if (call === c) await sender(c, "audio").replaceTrack(c.local.getAudioTracks()[0] || null);
    if (call === c) await sender(c, "video").replaceTrack(c.local.getVideoTracks()[0] || null);
  }
  $("#callScreen").onclick = async () => {
    const c = call;
    if (!c?.pc) return;
    if (c.screen) return stopScreen(c);
    let s;
    try { s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }); } catch { return; }
    if (call !== c) return s.getTracks().forEach((t) => t.stop());
    c.screen = s;
    s.getVideoTracks()[0].onended = () => stopScreen(c);
    await sender(c, "video").replaceTrack(s.getVideoTracks()[0]);
    if (s.getAudioTracks().length) {
      c.mix = new AudioContext();
      const out = c.mix.createMediaStreamDestination();
      c.mix.createMediaStreamSource(c.local).connect(out);
      c.mix.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(out);
      await sender(c, "audio").replaceTrack(out.stream.getAudioTracks()[0]);
    }
    toast("Sharing your screen.");
  };
});
