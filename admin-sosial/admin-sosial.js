/* Panel admin Global Social Chat (World Envy).
   Semua pengamanan sebenarnya ada di database (RLS dan fungsi khusus admin);
   halaman ini hanya antarmuka. */
(function () {
  "use strict";
  var SUPABASE_URL = "https://cbcfrnxgcbetueuyhfpe.supabase.co";
  var SUPABASE_KEY = "sb_publishable_hygoytfqzzQbI55iMeUiiA_4aLhnhkL";
  var IDLE_MS = 20 * 60 * 1000;

  var db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { storageKey: "world-envy-admin-sosial", persistSession: true, autoRefreshToken: true }
  });
  var $ = function (id) { return document.getElementById(id); };
  var S = { members: [], byId: new Map(), uid: null, idleTimer: 0 };

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function hue(s) { var h = 0; s = String(s || "?"); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; }
  function when(iso) { if (!iso) return "-"; try { return new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }); } catch (e) { return iso; } }
  function fr(m) {
    m = String(m || "");
    if (/non-2xx|Edge Function/i.test(m)) return "Server sedang bermasalah. Coba lagi beberapa saat lagi.";
    if (/failed to fetch|networkerror|load failed/i.test(m)) return "Koneksi internet bermasalah. Periksa jaringanmu lalu coba lagi.";
    if (/row-level security|permission denied|not authorized|forbidden/i.test(m)) return "Kamu tidak punya izin untuk tindakan ini.";
    if (/jwt|expired/i.test(m)) return "Sesi habis. Silakan masuk lagi.";
    if (/duplicate key|already exists/i.test(m)) return "Data itu sudah ada.";
    return m;
  }
  function say(node, text, kind) { node.textContent = fr(text); node.className = "msg" + (kind ? " " + kind : ""); }
  function appMsg(t, k) { say($("app-msg"), t, k); if (t && k === "ok") setTimeout(function () { if ($("app-msg").textContent === t) say($("app-msg"), ""); }, 4000); }
  function avatar(m, size) {
    var a = el("div", "av");
    if (size) { a.style.width = a.style.height = size + "px"; a.style.flexBasis = size + "px"; }
    a.style.background = "hsl(" + hue(m.username) + ",45%,38%)";
    a.textContent = (m.username || "?").charAt(0).toUpperCase();
    return a;
  }

  /* ---------- masuk / keluar ---------- */
  function resetIdle() {
    clearTimeout(S.idleTimer);
    if (!S.uid) return;
    S.idleTimer = setTimeout(function () { logout("Sesi berakhir karena tidak aktif."); }, IDLE_MS);
  }
  ["click", "keydown", "touchstart", "mousemove"].forEach(function (ev) { document.addEventListener(ev, resetIdle, { passive: true }); });

  async function enter(user) {
    var r = await db.rpc("is_world_envy_admin");
    if (r.error || r.data !== true) { await db.auth.signOut(); S.uid = null; return false; }
    S.uid = user.id;
    $("who").textContent = user.email || "";
    $("login").hidden = true; $("app").hidden = false; $("logout").hidden = false;
    resetIdle();
    await loadMembers();
    return true;
  }
  async function logout(note) {
    await db.auth.signOut();
    S.uid = null; clearTimeout(S.idleTimer);
    $("app").hidden = true; $("login").hidden = false; $("logout").hidden = true; $("who").textContent = "";
    $("password").value = "";
    say($("login-msg"), note || "", note ? "err" : "");
  }
  $("login-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    var btn = e.currentTarget.querySelector("button[type=submit]"); btn.disabled = true;
    say($("login-msg"), "Memeriksa akun...");
    var r = await db.auth.signInWithPassword({ email: $("email").value.trim(), password: $("password").value });
    if (r.error) { btn.disabled = false; return say($("login-msg"), "Login gagal. Periksa email dan password.", "err"); }
    var ok = await enter(r.data.user);
    btn.disabled = false;
    if (!ok) say($("login-msg"), "Akun ini bukan admin.", "err"); else say($("login-msg"), "");
  });
  $("logout").addEventListener("click", function () { logout(); });

  /* ---------- tab ---------- */
  document.querySelectorAll(".tab").forEach(function (t) {
    t.addEventListener("click", function () {
      document.querySelectorAll(".tab").forEach(function (x) { x.classList.toggle("on", x === t); x.setAttribute("aria-selected", x === t); });
      ["akun", "pesan", "kata", "log"].forEach(function (k) { $("tab-" + k).hidden = k !== t.dataset.tab; });
      appMsg("");
      if (t.dataset.tab === "pesan") loadMessages();
      if (t.dataset.tab === "kata") loadTerms();
      if (t.dataset.tab === "log") loadLogs();
    });
  });

  /* ---------- dialog ---------- */
  var lastFocus;
  function openDialog(build) {
    lastFocus = document.activeElement;
    var d = $("dlg"); d.textContent = "";
    build(d, closeDialog);
    $("modal").hidden = false;
    var f = d.querySelector("input,textarea,select,button"); if (f) f.focus();
  }
  function closeDialog() { $("modal").hidden = true; $("dlg").textContent = ""; if (lastFocus && lastFocus.focus) lastFocus.focus(); }
  $("modal").addEventListener("mousedown", function (e) { if (e.target === $("modal")) closeDialog(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("modal").hidden) closeDialog(); });

  function confirmDialog(title, text, label, opts, action) {
    opts = opts || {};
    openDialog(function (d, close) {
      d.appendChild(el("h2", null, title));
      d.appendChild(el("p", "txt", text));
      var input = null, msg = el("p", "msg");
      if (opts.type) {
        d.appendChild(el("label", null, 'Ketik "' + opts.type + '" untuk melanjutkan'));
        input = el("input"); input.type = "text"; input.autocomplete = "off"; d.appendChild(input);
      }
      d.appendChild(msg);
      var acts = el("div", "acts");
      var ok = el("button", "btn " + (opts.danger ? "bad" : "primary"), label); ok.type = "button";
      var no = el("button", "btn", "Batal"); no.type = "button";
      no.addEventListener("click", close);
      ok.addEventListener("click", async function () {
        if (input && input.value.trim() !== opts.type) return say(msg, "Teks konfirmasi belum sesuai.", "err");
        ok.disabled = true;
        try { await action(); close(); } catch (e) { ok.disabled = false; say(msg, e.message || String(e), "err"); }
      });
      acts.append(ok, no); d.appendChild(acts);
    });
  }

  /* ---------- akun ---------- */
  async function loadMembers() {
    appMsg("Memuat akun...");
    var r = await db.rpc("admin_list_members");
    if (r.error) return appMsg("Gagal memuat akun: " + r.error.message, "err");
    S.members = r.data || [];
    S.byId = new Map(S.members.map(function (m) { return [m.user_id, m]; }));
    appMsg("");
    renderMembers();
  }
  function statusBadges(m) {
    var b = el("div", "badges");
    if (m.is_admin) b.appendChild(el("span", "b adm", "ADMIN"));
    var st = { approved: ["ok", "Disetujui"], pending: ["warn", "Menunggu"], rejected: ["bad", "Ditolak"] }[m.approval_status] || ["", m.approval_status];
    b.appendChild(el("span", "b " + st[0], st[1]));
    if (m.is_suspended) b.appendChild(el("span", "b bad", "Ditangguhkan"));
    return b;
  }
  function renderMembers() {
    var q = $("q").value.trim().toLowerCase(), f = $("flt").value;
    var rows = S.members.filter(function (m) {
      if (q && String(m.username).toLowerCase().indexOf(q) < 0) return false;
      if (f === "suspended") return m.is_suspended;
      if (f !== "all") return m.approval_status === f;
      return true;
    });
    $("count").textContent = rows.length + " dari " + S.members.length + " akun";
    var box = $("members"); box.textContent = "";
    if (!rows.length) { box.appendChild(el("p", "muted", "Tidak ada akun yang cocok.")); return; }
    rows.forEach(function (m) {
      var it = el("article", "item");
      var top = el("div", "row"); top.appendChild(avatar(m));
      var info = el("div"); info.style.minWidth = "0";
      info.appendChild(el("div", "name", m.username));
      info.appendChild(statusBadges(m));
      top.appendChild(info); it.appendChild(top);
      it.appendChild(el("div", "muted", "Bergabung " + when(m.created_at) + " \u00b7 " + m.message_count + " pesan \u00b7 terakhir " + when(m.last_message_at)));
      if (m.bio) it.appendChild(el("div", "bio", m.bio));
      if (m.is_suspended && m.suspended_reason) it.appendChild(el("div", "muted", "Alasan tangguh: " + m.suspended_reason));
      if (!m.is_admin) {
        var a = el("div", "acts");
        function btn(label, cls, fn) { var b = el("button", "btn sm " + (cls || ""), label); b.type = "button"; b.addEventListener("click", fn); a.appendChild(b); }
        if (m.approval_status !== "approved") btn("Setujui", "primary", function () { quick(m, { p_status: "approved" }, "Akun disetujui."); });
        if (m.approval_status !== "rejected") btn("Tolak", "bad", function () {
          confirmDialog("Tolak akun", "Akun " + m.username + " akan ditolak dan langsung dihapus otomatis beserta semua pesannya. Orangnya masih bisa mendaftar lagi.", "Tolak dan hapus", { danger: true }, async function () {
            var r = await db.rpc("admin_update_member", { p_user_id: m.user_id, p_status: "rejected" });
            if (r.error) throw r.error; appMsg("Akun ditolak dan dihapus.", "ok"); await loadMembers();
          });
        });
        btn("Ubah", "", function () { editDialog(m); });
        btn(m.is_suspended ? "Aktifkan lagi" : "Tangguhkan", "", function () { m.is_suspended ? quick(m, { p_suspended: false }, "Penangguhan dicabut.") : suspendDialog(m); });
        btn("Hapus pesan", "bad", function () {
          confirmDialog("Hapus semua pesan", "Semua pesan dari " + m.username + " (" + m.message_count + " pesan) akan dihapus permanen.", "Hapus pesan", { danger: true }, async function () {
            var r = await db.rpc("admin_clear_member_messages", { p_user_id: m.user_id });
            if (r.error) throw r.error; appMsg(r.data + " pesan dihapus.", "ok"); await loadMembers();
          });
        });
        btn("Hapus akun", "bad", function () {
          confirmDialog("Hapus akun", "Akun " + m.username + " beserta semua pesannya akan dihapus permanen. Orangnya bisa mendaftar lagi.", "Hapus akun", { danger: true, type: m.username }, async function () {
            var r = await db.rpc("admin_delete_member", { p_user_id: m.user_id });
            if (r.error) throw r.error; appMsg("Akun dihapus.", "ok"); await loadMembers();
          });
        });
        it.appendChild(a);
      }
      box.appendChild(it);
    });
  }
  async function quick(m, extra, okText) {
    var args = Object.assign({ p_user_id: m.user_id }, extra);
    var r = await db.rpc("admin_update_member", args);
    if (r.error) return appMsg(r.error.message, "err");
    appMsg(okText, "ok"); await loadMembers();
  }
  function suspendDialog(m) {
    openDialog(function (d, close) {
      d.appendChild(el("h2", null, "Tangguhkan " + m.username));
      d.appendChild(el("p", "muted", "Akun tidak bisa login dan tidak bisa mengirim pesan sampai diaktifkan lagi."));
      d.appendChild(el("label", null, "Alasan (opsional, maks. 200 karakter)"));
      var t = el("textarea"); t.maxLength = 200; d.appendChild(t);
      var msg = el("p", "msg"); d.appendChild(msg);
      var acts = el("div", "acts");
      var ok = el("button", "btn primary", "Tangguhkan"); ok.type = "button";
      var no = el("button", "btn", "Batal"); no.type = "button"; no.addEventListener("click", close);
      ok.addEventListener("click", async function () {
        ok.disabled = true;
        var r = await db.rpc("admin_update_member", { p_user_id: m.user_id, p_suspended: true, p_reason: t.value });
        if (r.error) { ok.disabled = false; return say(msg, r.error.message, "err"); }
        close(); appMsg("Akun ditangguhkan.", "ok"); await loadMembers();
      });
      acts.append(ok, no); d.appendChild(acts);
    });
  }
  function editDialog(m) {
    openDialog(function (d, close) {
      d.appendChild(el("h2", null, "Ubah akun"));
      d.appendChild(el("label", null, "Username (3-24: huruf, angka, garis bawah)"));
      var u = el("input"); u.type = "text"; u.maxLength = 24; u.value = m.username; d.appendChild(u);
      d.appendChild(el("label", null, "Bio (maks. 160 karakter, kosongkan untuk menghapus)"));
      var b = el("textarea"); b.maxLength = 160; b.value = m.bio || ""; d.appendChild(b);
      d.appendChild(el("label", null, "Status"));
      var s = el("select");
      [["pending", "Menunggu persetujuan"], ["approved", "Disetujui"]].forEach(function (o) { var op = el("option", null, o[1]); op.value = o[0]; if (o[0] === m.approval_status) op.selected = true; s.appendChild(op); });
      d.appendChild(s);
      var msg = el("p", "msg"); d.appendChild(msg);
      var acts = el("div", "acts");
      var ok = el("button", "btn primary", "Simpan"); ok.type = "button";
      var no = el("button", "btn", "Batal"); no.type = "button"; no.addEventListener("click", close);
      ok.addEventListener("click", async function () {
        var args = { p_user_id: m.user_id, p_bio: b.value };
        if (u.value.trim() !== m.username) args.p_username = u.value.trim();
        if (s.value !== m.approval_status) args.p_status = s.value;
        ok.disabled = true;
        var r = await db.rpc("admin_update_member", args);
        if (r.error) { ok.disabled = false; return say(msg, r.error.message, "err"); }
        close(); appMsg("Akun diperbarui.", "ok"); await loadMembers();
      });
      acts.append(ok, no); d.appendChild(acts);
    });
  }
  $("q").addEventListener("input", renderMembers);
  $("flt").addEventListener("change", renderMembers);
  $("reload").addEventListener("click", loadMembers);

  /* ---------- pesan ---------- */
  var MSGS = [];
  async function loadMessages() {
    appMsg("Memuat pesan...");
    var r = await db.from("community_messages").select("id,user_id,content,created_at,is_pinned,reply_to_id").order("created_at", { ascending: false }).limit(150);
    if (r.error) return appMsg("Gagal memuat pesan: " + r.error.message, "err");
    MSGS = r.data || []; appMsg(""); renderMessages();
  }
  function renderMessages() {
    var q = $("mq").value.trim().toLowerCase();
    var box = $("messages"); box.textContent = "";
    var rows = MSGS.filter(function (x) {
      var m = S.byId.get(x.user_id), n = m ? m.username.toLowerCase() : "";
      return !q || x.content.toLowerCase().indexOf(q) >= 0 || n.indexOf(q) >= 0;
    });
    if (!rows.length) { box.appendChild(el("p", "muted", "Tidak ada pesan.")); return; }
    rows.forEach(function (x) {
      var m = S.byId.get(x.user_id) || { username: "Anggota", user_id: x.user_id };
      var it = el("article", "item");
      var top = el("div", "row"); top.appendChild(avatar(m, 34));
      var info = el("div"); info.style.minWidth = "0";
      info.appendChild(el("div", "name", m.username + (x.is_pinned ? " \u00b7 DISEMATKAN" : "")));
      info.appendChild(el("div", "muted", when(x.created_at)));
      top.appendChild(info); it.appendChild(top);
      it.appendChild(el("div", "txt", x.content));
      var a = el("div", "acts");
      var pin = el("button", "btn sm", x.is_pinned ? "Lepas pin" : "Sematkan"); pin.type = "button";
      pin.addEventListener("click", async function () {
        var r = await db.rpc("set_community_message_pin", { p_message_id: x.id, p_pinned: !x.is_pinned });
        if (r.error) return appMsg(r.error.message, "err"); await loadMessages();
      });
      var del = el("button", "btn sm bad", "Hapus"); del.type = "button";
      del.addEventListener("click", function () {
        confirmDialog("Hapus pesan", "Pesan ini akan dihapus permanen untuk semua orang.", "Hapus", { danger: true }, async function () {
          var r = await db.from("community_messages").delete().eq("id", x.id);
          if (r.error) throw r.error; await loadMessages();
        });
      });
      a.append(pin, del); it.appendChild(a); box.appendChild(it);
    });
  }
  $("mq").addEventListener("input", renderMessages);
  $("mreload").addEventListener("click", loadMessages);

  /* ---------- kata terlarang ---------- */
  async function loadTerms() {
    var r = await db.from("community_filter_terms").select("id,term").order("term");
    if (r.error) return appMsg("Gagal memuat daftar: " + r.error.message, "err");
    var box = $("terms"); box.textContent = "";
    (r.data || []).forEach(function (t) {
      var c = el("span", "chip"); c.appendChild(el("span", null, t.term));
      var b = el("button", null, "\u00d7"); b.type = "button"; b.setAttribute("aria-label", "Hapus " + t.term);
      b.addEventListener("click", async function () {
        var d = await db.from("community_filter_terms").delete().eq("id", t.id);
        if (d.error) return appMsg(d.error.message, "err"); loadTerms();
      });
      c.appendChild(b); box.appendChild(c);
    });
    if (!(r.data || []).length) box.appendChild(el("p", "muted", "Belum ada kata."));
  }
  $("term-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    var v = $("term").value.trim().toLowerCase();
    if (v.length < 2 || v.length > 80) return appMsg("Kata harus 2-80 karakter.", "err");
    var r = await db.from("community_filter_terms").insert({ term: v, created_by: S.uid });
    if (r.error) return appMsg(r.error.code === "23505" ? "Kata itu sudah ada." : r.error.message, "err");
    $("term").value = ""; appMsg("Kata ditambahkan.", "ok"); loadTerms();
  });

  /* ---------- log ---------- */
  async function loadLogs() {
    var r = await db.from("chat_admin_log").select("id,admin_id,action,target,detail,created_at").order("created_at", { ascending: false }).limit(100);
    if (r.error) return appMsg("Gagal memuat log: " + r.error.message, "err");
    var box = $("logs"); box.textContent = "";
    var names = { update_member: "Ubah akun", clear_messages: "Hapus pesan akun", delete_member: "Hapus akun" };
    (r.data || []).forEach(function (l) {
      var t = S.byId.get(l.target);
      var it = el("article", "item");
      it.appendChild(el("div", "name", (names[l.action] || l.action) + (t ? " \u00b7 " + t.username : "")));
      it.appendChild(el("div", "txt", l.detail || "-"));
      it.appendChild(el("div", "muted", when(l.created_at)));
      box.appendChild(it);
    });
    if (!(r.data || []).length) box.appendChild(el("p", "muted", "Belum ada catatan."));
  }

  /* ---------- awal ---------- */
  (async function init() {
    var s = await db.auth.getSession();
    if (s.data && s.data.session) { var ok = await enter(s.data.session.user); if (!ok) say($("login-msg"), "Akun ini bukan admin.", "err"); }
  })();
})();
