/* Tambahan Global Social Chat (World Envy)
   Tampilan ala Discord, avatar huruf, bio, profil anggota, hapus pesan sendiri.
   Dipasang di atas kode chat yang sudah ada; memakai klien `memberDb` milik halaman. */
(function () {
  "use strict";
  if (typeof memberDb === "undefined" || typeof SUPABASE_URL === "undefined") return;

  var BIO_MAX = 160;
  var state = { me: null, profiles: new Map(), queue: new Set(), timer: 0, modalFor: null };
  var $ = function (id) { return document.getElementById(id); };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function hue(name) {
    var h = 0, s = String(name || "?");
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return h;
  }
  function initial(name) {
    var c = String(name || "?").trim().charAt(0).toUpperCase();
    return c || "?";
  }
  function fillAvatar(node, profile, name) {
    var nm = name || (profile && profile.username) || "?";
    node.textContent = initial(nm);
    node.style.setProperty("--h", hue(nm));
  }

  /* ---------- profil: ambil dan simpan sementara ---------- */
  function queueProfiles(ids) {
    ids.forEach(function (id) { if (id && !state.profiles.has(id)) state.queue.add(id); });
    if (state.queue.size && !state.timer) state.timer = setTimeout(flushQueue, 150);
  }
  async function flushQueue() {
    state.timer = 0;
    var ids = Array.from(state.queue).slice(0, 100);
    ids.forEach(function (i) { state.queue.delete(i); });
    if (!ids.length) return;
    var r = await memberDb.from("community_members").select("user_id,username,bio,created_at").in("user_id", ids);
    (r.data || []).forEach(function (p) { state.profiles.set(p.user_id, p); });
    ids.forEach(function (i) { if (!state.profiles.has(i)) state.profiles.set(i, { user_id: i, username: "Anggota", bio: "" }); });
    decorateAll();
    if (state.queue.size) state.timer = setTimeout(flushQueue, 150);
  }

  /* ---------- hiasan pesan (tampilan Discord) ---------- */
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function dayKey(d) { return d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate(); }
  function clock(d) { return pad(d.getHours()) + "." + pad(d.getMinutes()); }
  function dayLabel(d) {
    var now = new Date(), y = new Date(now.getTime() - 864e5);
    if (dayKey(d) === dayKey(now)) return "Hari ini";
    if (dayKey(d) === dayKey(y)) return "Kemarin";
    return d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
  }
  function enhance(art) {
    var uid = art.dataset.userId;
    if (!uid) return;
    if (art.dataset.dc !== "1") {
      art.dataset.dc = "1";
      art.classList.add("dc-msg");
      var head = art.querySelector(".social-chat-message-head");
      var av = head && head.querySelector(".social-chat-avatar");
      var name = head && head.querySelector("strong");
      var time = name && name.nextElementSibling;
      if (time) time.classList.add("dc-time");
      var d = new Date(art.dataset.ts || "");
      if (time && !isNaN(d)) { time.textContent = dayLabel(d) + " " + clock(d); art.dataset.clock = clock(d); }
      var avBox = el("div", "dc-msg-av");
      if (av) avBox.appendChild(av);
      var main = el("div", "dc-msg-main");
      var actions = art.querySelector(".social-chat-message-actions");
      Array.prototype.slice.call(art.children).forEach(function (c) {
        if (c !== actions && c !== avBox) main.appendChild(c);
      });
      art.insertBefore(avBox, art.firstChild);
      art.insertBefore(main, actions || null);
      var ref = main.querySelector(".social-chat-reply-ref");
      if (ref) art.classList.add("dc-has-ref");
      if (actions) actions.classList.add("dc-actions");
      [av, name].forEach(function (n) {
        if (!n) return;
        n.classList.add("plus-clickable");
        n.setAttribute("role", "button");
        n.setAttribute("tabindex", "0");
        n.addEventListener("click", function (e) { e.stopPropagation(); openProfile(uid); });
        n.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openProfile(uid); } });
      });
      if (name) name.setAttribute("aria-label", "Lihat profil " + name.textContent);
      addOwnDelete(art, uid);
      if (art.classList.contains("pinned")) art.classList.add("dc-pin");
    }
    var p = state.profiles.get(uid);
    var av2 = art.querySelector(".social-chat-avatar");
    var nm = art.querySelector(".dc-msg-main strong");
    if (av2) fillAvatar(av2, p, nm ? nm.textContent : (p && p.username));
    if (!p) queueProfiles([uid]);
  }
  function addOwnDelete(art, uid) {
    if (!state.me || state.me.id !== uid) return;
    var box = art.querySelector(".social-chat-message-actions");
    if (!box) { box = el("div", "social-chat-message-actions dc-actions"); art.appendChild(box); }
    var has = Array.prototype.some.call(box.querySelectorAll("button"), function (b) { return b.textContent === "Hapus"; });
    if (has) return;
    var b = el("button", "social-chat-btn", "Hapus");
    b.type = "button";
    b.setAttribute("aria-label", "Hapus pesan saya");
    b.addEventListener("click", function () { deleteOwn(art.dataset.messageId, art, b); });
    box.appendChild(b);
  }
  async function deleteOwn(id, art, btn) {
    if (!id || !state.me) return;
    if (!window.confirm("Hapus pesan ini? Tindakan ini tidak bisa dibatalkan.")) return;
    btn.disabled = true;
    var r = await memberDb.from("community_messages").delete().eq("id", id).eq("user_id", state.me.id).select("id");
    if (r.error || !(r.data && r.data.length)) {
      btn.disabled = false;
      window.alert("Pesan gagal dihapus." + (r.error ? " " + friendly(r.error.message) : ""));
      return;
    }
    art.remove(); // pembaruan real-time akan merapikan tampilan semua pengguna
  }
  var feedObs = null;
  function decorateAll() {
    var feed = $("social-chat-feed");
    if (!feed) return;
    if (feedObs) feedObs.disconnect();
    var prev = null, prevDay = "", prevTs = 0;
    Array.prototype.slice.call(feed.querySelectorAll(".dc-divider")).forEach(function (n) { n.remove(); });
    Array.prototype.slice.call(feed.children).forEach(function (a) {
      if (!a.matches || !a.matches("article.social-chat-message")) return;
      enhance(a);
      var d = new Date(a.dataset.ts || "");
      var ok = !isNaN(d);
      var dk = ok ? dayKey(d) : "";
      if (ok && dk !== prevDay) {
        var dv = el("div", "dc-divider");
        dv.setAttribute("role", "separator");
        dv.appendChild(el("span", null, dayLabel(d)));
        feed.insertBefore(dv, a);
        prev = null;
      }
      var cont = !!(prev && ok && prev.dataset.userId === a.dataset.userId && (d.getTime() - prevTs) < 7 * 60000 &&
        !a.classList.contains("dc-has-ref") && !a.classList.contains("pinned") && !prev.classList.contains("pinned"));
      a.classList.toggle("dc-cont", cont);
      prev = a; prevDay = dk; prevTs = ok ? d.getTime() : 0;
    });
    if (feedObs) feedObs.observe(feed, { childList: true });
    updateJump();
  }

  /* ---------- akun saya ---------- */
  async function loadMe() {
    try {
      var s = await memberDb.auth.getSession();
      var u = s.data && s.data.session && s.data.session.user;
      state.me = null;
      if (u) {
        var r = await memberDb.from("community_members")
          .select("user_id,username,approval_status,is_suspended,suspended_reason,bio,created_at,username_changed_at")
          .eq("user_id", u.id).maybeSingle();
        if (r.data) { state.me = { id: u.id, row: r.data }; state.profiles.set(u.id, r.data); }
      }
    } catch (e) { state.me = null; }
    decorateMemberCard();
    decorateAll();
  }
  function decorateMemberCard() {
    var card = $("social-chat-member-card");
    if (!card) return;
    var bar = card.querySelector(".social-chat-userbar");
    var btn = $("plus-me-btn");
    if (!state.me) { if (btn) btn.remove(); var w = $("plus-suspended"); if (w) w.remove(); return; }
    if (!btn && bar) {
      btn = el("button", "social-chat-btn plus-me-btn", "Profil saya");
      btn.id = "plus-me-btn";
      btn.type = "button";
      btn.addEventListener("click", function () { if (state.me) openProfile(state.me.id); });
      bar.appendChild(btn);
    }
    var sus = $("plus-suspended");
    if (state.me.row.is_suspended) {
      if (!sus) { sus = el("div", "social-chat-notice"); sus.id = "plus-suspended"; sus.style.marginTop = "12px"; card.appendChild(sus); }
      sus.textContent = "Akun kamu ditangguhkan oleh admin, jadi belum bisa mengirim pesan." + (state.me.row.suspended_reason ? " Alasan: " + state.me.row.suspended_reason : "");
    } else if (sus) { sus.remove(); }
  }

  /* ---------- jendela profil ---------- */
  var modal, panel, lastFocus;
  function ensureModal() {
    if (modal) return;
    modal = el("div", "plus-modal");
    modal.hidden = true;
    panel = el("div", "social-chat-card plus-panel");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", "Profil anggota");
    modal.appendChild(panel);
    modal.addEventListener("mousedown", function (e) { if (e.target === modal) closeProfile(); });
    document.addEventListener("keydown", function (e) { if (!modal.hidden && e.key === "Escape") closeProfile(); });
    document.body.appendChild(modal);
  }
  function closeProfile() {
    if (!modal) return;
    modal.hidden = true;
    state.modalFor = null;
    document.body.style.overflow = "";
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function dateId(iso) {
    try { return new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }); } catch (e) { return ""; }
  }
  async function openProfile(uid) {
    ensureModal();
    lastFocus = document.activeElement;
    state.modalFor = uid;
    var p = state.profiles.get(uid);
    if (!p || p.bio == null) {
      var r = await memberDb.from("community_members").select("user_id,username,bio,created_at").eq("user_id", uid).maybeSingle();
      if (r.data) { p = r.data; state.profiles.set(uid, p); }
    }
    if (!p) { p = { user_id: uid, username: "Anggota", bio: "" }; }
    renderProfile(p, !!(state.me && state.me.id === uid));
    modal.hidden = false;
    document.body.style.overflow = "hidden";
    var c = panel.querySelector(".plus-close");
    if (c) c.focus();
  }
  function profileHead(p) {
    var head = el("div", "plus-prof-head");
    var av = el("div", "plus-avatar-lg");
        fillAvatar(av, p, p.username);
    var box = el("div");
    box.appendChild(el("div", "plus-prof-name", p.username));
    if (p.created_at) box.appendChild(el("div", "plus-prof-meta", "Bergabung " + dateId(p.created_at)));
    head.append(av, box);
    return head;
  }
  function renderProfile(p, own) {
    panel.textContent = "";
    var close = el("button", "social-chat-btn plus-close", "\u00d7");
    close.type = "button";
    close.setAttribute("aria-label", "Tutup profil");
    close.addEventListener("click", closeProfile);
    panel.appendChild(close);
    panel.appendChild(profileHead(p));
    if (!own) {
      var bio = el("p", "plus-bio" + (p.bio ? "" : " empty"), p.bio || "Belum ada bio.");
      panel.appendChild(bio);
      return;
    }
    var row = state.me.row;
    var form = el("form", "plus-form");
    form.noValidate = true;

    var l2 = el("label", null, "Bio");
    l2.setAttribute("for", "plus-bio");
    var ta = el("textarea");
    ta.id = "plus-bio"; ta.maxLength = BIO_MAX; ta.value = row.bio || ""; ta.placeholder = "Ceritakan sedikit tentang dirimu";
    var count = el("span", "plus-count", (ta.value.length) + "/" + BIO_MAX);
    ta.addEventListener("input", function () { count.textContent = ta.value.length + "/" + BIO_MAX; });

    var msg = el("p", "plus-msg"); msg.setAttribute("role", "status");
    var save = el("button", "social-chat-btn primary", "Simpan profil");
    save.type = "submit";
    form.append(l2, ta, count, msg, save);
    form.addEventListener("submit", function (e) { e.preventDefault(); saveProfile({ bio: ta.value, msg: msg, btn: save }); });
    panel.appendChild(form);

    panel.appendChild(el("hr", "plus-sep"));
    var pw = el("form", "plus-form");
    pw.noValidate = true;
    var l3 = el("label", null, "Ganti password"); l3.setAttribute("for", "plus-newpass");
    var np = el("input"); np.type = "password"; np.id = "plus-newpass"; np.autocomplete = "new-password"; np.minLength = 8; np.maxLength = 128; np.placeholder = "Password baru (minimal 8 karakter)";
    var pmsg = el("p", "plus-msg"); pmsg.setAttribute("role", "status");
    var pb = el("button", "social-chat-btn", "Ganti password"); pb.type = "submit";
    pw.append(l3, np, pmsg, pb);
    pw.addEventListener("submit", async function (e) {
      e.preventDefault();
      var v = np.value;
      if (v.length < 8 || v.length > 128) { pmsg.textContent = "Password harus 8-128 karakter."; pmsg.className = "plus-msg err"; return; }
      if (v.toLowerCase() === String(row.username).toLowerCase()) { pmsg.textContent = "Password tidak boleh sama dengan username."; pmsg.className = "plus-msg err"; return; }
      pb.disabled = true;
      var r = await memberDb.auth.updateUser({ password: v });
      pb.disabled = false;
      if (r.error) { pmsg.textContent = "Gagal ganti password. " + friendly(r.error.message); pmsg.className = "plus-msg err"; return; }
      np.value = "";
      pmsg.textContent = "Password berhasil diganti."; pmsg.className = "plus-msg ok";
    });
    panel.appendChild(pw);
  }

  async function saveProfile(o) {
    var msg = o.msg;
    function fail(t) { msg.textContent = t; msg.className = "plus-msg err"; o.btn.disabled = false; }
    if (!state.me) return fail("Silakan login lagi.");
    var row = state.me.row;
    if (row.approval_status !== "approved" || row.is_suspended) return fail("Akun harus disetujui dan tidak ditangguhkan.");
    var bio = o.bio.trim();
    if (bio.length > BIO_MAX) return fail("Bio maksimal " + BIO_MAX + " karakter.");
    o.btn.disabled = true;
    msg.textContent = "Menyimpan..."; msg.className = "plus-msg";
    try {
      var rpc = await memberDb.rpc("update_my_profile", { p_bio: bio });
      if (rpc.error) return fail(friendly(rpc.error.message));
    } catch (e) { return fail("Terjadi kesalahan. Coba lagi beberapa saat lagi."); }
    row.bio = bio;
    state.profiles.set(state.me.id, Object.assign({}, state.profiles.get(state.me.id) || {}, row));
    o.btn.disabled = false;
    decorateAll();
    renderProfile(state.profiles.get(state.me.id), true);
    var m2 = panel.querySelector(".plus-msg"); if (m2) { m2.textContent = "Profil tersimpan."; m2.className = "plus-msg ok"; }
  }
  function friendly(m) { return typeof weFriendly === "function" ? weFriendly(m) : String(m || "Terjadi kesalahan."); }

  /* ---------- pasang ---------- */
  /* ---------- tombol "pesan terbaru", composer, drawer anggota ---------- */
  function nearBottom(f) { return f.scrollHeight - f.scrollTop - f.clientHeight < 140; }
  function updateJump() {
    var f = $("social-chat-feed"), j = $("dc-jump");
    if (f && j) j.hidden = nearBottom(f);
  }
  function setupUi() {
    var f = $("social-chat-feed"), j = $("dc-jump");
    if (f) {
      f.addEventListener("scroll", updateJump, { passive: true });
      f.addEventListener("click", function (e) {
        if (!window.matchMedia("(hover:none)").matches) return;
        if (e.target.closest("button,a,.plus-clickable")) return;
        var m = e.target.closest(".dc-msg");
        var cur = f.querySelector(".dc-msg.dc-active");
        if (cur && cur !== m) cur.classList.remove("dc-active");
        if (m) m.classList.toggle("dc-active");
      });
    }
    if (j) j.addEventListener("click", function () { if (f) f.scrollTo({ top: f.scrollHeight, behavior: "smooth" }); });
    var ta = $("social-chat-message-input"), form = $("social-chat-composer");
    if (ta) {
      var grow = function () { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 140) + "px"; };
      ta.addEventListener("input", grow);
      if (form) form.addEventListener("submit", function () { setTimeout(grow, 60); });
      ta.addEventListener("keydown", function (e) {
        if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
        if (window.matchMedia("(pointer:coarse)").matches) return;
        e.preventDefault();
        if (form && ta.value.trim()) { if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event("submit", { cancelable: true })); }
      });
    }
    var app = $("dc-app"), btn = $("dc-members-btn"), scrim = $("dc-scrim");
    function side(open) {
      if (!app) return;
      app.classList.toggle("dc-open", open);
      if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
      if (scrim) scrim.hidden = !open;
    }
    if (btn) btn.addEventListener("click", function () { side(!app.classList.contains("dc-open")); });
    if (scrim) scrim.addEventListener("click", function () { side(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && app && app.classList.contains("dc-open")) side(false); });
  }

  function start() {
    var feed = $("social-chat-feed");
    setupUi();
    if (feed) {
      feedObs = new MutationObserver(function () { decorateAll(); });
      feedObs.observe(feed, { childList: true });
      decorateAll();
    }
    memberDb.auth.onAuthStateChange(function () { setTimeout(loadMe, 0); });
    loadMe();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
