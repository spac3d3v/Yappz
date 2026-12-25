// Public values: safe to ship in the browser. Access is enforced by row level security.
// Never put the service_role / secret key in this file.
window.YAPPZ = {
  contact: "", // email shown on the privacy page
  termsVersion: "2026-12-24",
  url: "https://tkqerrwejkluhhvgeixy.supabase.co",
  key: "sb_publishable_1i31phU-xeEYzg_erXvjXA_bd7Bcury"
};
window.sb = window.supabase.createClient(window.YAPPZ.url, window.YAPPZ.key);
