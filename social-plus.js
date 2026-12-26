/* Tambahan Global Social Chat (World Envy)
   Foto profil, bio, profil anggota, hapus pesan sendiri.
   Dipasang di atas kode chat yang sudah ada; memakai klien `memberDb` milik halaman. */
(function () {
  "use strict";
  if (typeof memberDb === "undefined" || typeof SUPABASE_URL === "undefined") return;

  var AV_BASE = SUPABASE_URL + "/storage/v1/object/public/avatars/";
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
  function avatarUrl(p) { return p && p.avatar_path ? AV_BASE + encodeURI(p.avatar_path) : ""; }
  function fillAvatar(node, profile, name) {
    node.textContent = "";
    var url = avatarUrl(profile);
    if (url) {
      var img = document.createElement("img");
      img.alt = "Foto profil " + (name || "anggota");
      img.loading = "lazy";
      img.decoding = "async";
      img.src = url;
      img.addEventListener("error", function () { img.remove(); node.textContent = (name || "?").charAt(0).toUpperCase(); node.classList.remove("plus-has-img"); });
      node.appendChild(img);
      node.classList.add("plus-has-img");
    } else {
      node.classList.remove("plus-has-img");
      node.textContent = (name || "?").charAt(0).toUpperCase() || "?";
    }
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
    var r = await memberDb.from("community_members").select("user_id,username,bio,avatar_path,created_at").in("user_id", ids);
    (r.data || []).forEach(function (p) { state.profiles.set(p.user_id, p); });
    ids.forEach(function (i) { if (!state.profiles.has(i)) state.profiles.set(i, { user_id: i, username: "Anggota", bio: "", avatar_path: "" }); });
    decorateAll();
    if (state.queue.size) state.timer = setTimeout(flushQueue, 150);
  }

  /* ---------- hiasan pesan ---------- */
  function enhance(art) {
    var uid = art.dataset.userId;
    if (!uid) return;
    var head = art.querySelector(".social-chat-message-head");
    var av = head && head.querySelector(".social-chat-avatar");
    var name = head && head.querySelector("strong");
    if (art.dataset.plus !== "1") {
      art.dataset.plus = "1";
      [av, name].forEach(function (n) {
        if (!n) return;
        n.classList.add("plus-clickable");
        n.setAttribute("role", "button");
        n.setAttribute("tabindex", "0");
        n.addEventListener("click", function () { openProfile(uid); });
        n.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openProfile(uid); } });
      });
      if (name) name.setAttribute("aria-label", "Lihat profil " + name.textContent);
      addOwnDelete(art, uid);
    }
    var p = state.profiles.get(uid);
    if (av && p) fillAvatar(av, p, name ? name.textContent : p.username);
    if (!p) queueProfiles([uid]);
  }
  function addOwnDelete(art, uid) {
    if (!state.me || state.me.id !== uid) return;
    var box = art.querySelector(".social-chat-message-actions");
    if (!box) { box = el("div", "social-chat-message-actions"); art.appendChild(box); }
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
      window.alert("Pesan gagal dihapus." + (r.error ? " " + r.error.message : ""));
      return;
    }
    art.remove(); // pembaruan real-time akan merapikan tampilan semua pengguna
  }
  function decorateAll() {
    var feed = $("social-chat-feed");
    if (!feed) return;
    feed.querySelectorAll("article.social-chat-message").forEach(function (a) {
      // pesan yang dibuat ulang tidak punya penanda; yang lama cukup diberi foto
      enhance(a);
    });
  }

  /* ---------- akun saya ---------- */
  async function loadMe() {
    try {
      var s = await memberDb.auth.getSession();
      var u = s.data && s.data.session && s.data.session.user;
      state.me = null;
      if (u) {
        var r = await memberDb.from("community_members")
          .select("user_id,username,approval_status,is_suspended,suspended_reason,bio,avatar_path,created_at,username_changed_at")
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
      var r = await memberDb.from("community_members").select("user_id,username,bio,avatar_path,created_at").eq("user_id", uid).maybeSingle();
      if (r.data) { p = r.data; state.profiles.set(uid, p); }
    }
    if (!p) { p = { user_id: uid, username: "Anggota", bio: "", avatar_path: "" }; }
    renderProfile(p, !!(state.me && state.me.id === uid));
    modal.hidden = false;
    document.body.style.overflow = "hidden";
    var c = panel.querySelector(".plus-close");
    if (c) c.focus();
  }
  function profileHead(p) {
    var head = el("div", "plus-prof-head");
    var av = el("div", "plus-avatar-lg");
    av.style.background = "hsl(" + hue(p.username) + ",45%,38%)";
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

    var l1 = el("label", null, "Foto profil (JPG, PNG, atau WebP)");
    l1.setAttribute("for", "plus-file");
    var file = el("input");
    file.type = "file"; file.id = "plus-file"; file.accept = "image/jpeg,image/png,image/webp";
    var rmRow = el("div", "plus-row");
    var rm = el("button", "social-chat-btn", "Hapus foto");
    rm.type = "button";
    rm.disabled = !row.avatar_path;
    var removePhoto = false;
    rm.addEventListener("click", function () { removePhoto = true; file.value = ""; rm.disabled = true; msg.textContent = "Foto akan dihapus saat kamu menekan Simpan."; msg.className = "plus-msg"; });
    rmRow.appendChild(rm);

    var l2 = el("label", null, "Bio");
    l2.setAttribute("for", "plus-bio");
    var ta = el("textarea");
    ta.id = "plus-bio"; ta.maxLength = BIO_MAX; ta.value = row.bio || ""; ta.placeholder = "Ceritakan sedikit tentang dirimu";
    var count = el("span", "plus-count", (ta.value.length) + "/" + BIO_MAX);
    ta.addEventListener("input", function () { count.textContent = ta.value.length + "/" + BIO_MAX; });

    var msg = el("p", "plus-msg"); msg.setAttribute("role", "status");
    var save = el("button", "social-chat-btn primary", "Simpan profil");
    save.type = "submit";
    form.append(l1, file, rmRow, l2, ta, count, msg, save);
    form.addEventListener("submit", function (e) { e.preventDefault(); saveProfile({ file: file.files[0], removePhoto: removePhoto, bio: ta.value, msg: msg, btn: save }); });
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
      if (r.error) { pmsg.textContent = "Gagal: " + r.error.message; pmsg.className = "plus-msg err"; return; }
      np.value = "";
      pmsg.textContent = "Password berhasil diganti."; pmsg.className = "plus-msg ok";
    });
    panel.appendChild(pw);
  }

  /* kecilkan foto ke 256x256 (potong tengah) supaya ringan */
  async function shrinkImage(file) {
    var bmp = await createImageBitmap(file);
    var side = Math.min(bmp.width, bmp.height);
    var sx = (bmp.width - side) / 2, sy = (bmp.height - side) / 2;
    var cv = document.createElement("canvas");
    cv.width = 256; cv.height = 256;
    var ctx = cv.getContext("2d");
    ctx.drawImage(bmp, sx, sy, side, side, 0, 0, 256, 256);
    if (bmp.close) bmp.close();
    return await new Promise(function (res, rej) { cv.toBlob(function (b) { b ? res(b) : rej(new Error("Gagal memproses gambar.")); }, "image/jpeg", 0.86); });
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
    var newPath = null, oldPath = row.avatar_path || "";
    try {
      if (o.file) {
        if (!/^image\/(jpeg|png|webp)$/.test(o.file.type)) return fail("Format foto harus JPG, PNG, atau WebP.");
        if (o.file.size > 8 * 1024 * 1024) return fail("Ukuran foto maksimal 8 MB.");
        var blob = await shrinkImage(o.file);
        newPath = state.me.id + "/avatar-" + Date.now() + ".jpg";
        var up = await memberDb.storage.from("avatars").upload(newPath, blob, { contentType: "image/jpeg", cacheControl: "3600", upsert: false });
        if (up.error) return fail("Foto gagal diunggah: " + up.error.message);
      } else if (o.removePhoto) { newPath = ""; }
      var rpc = await memberDb.rpc("update_my_profile", newPath === null ? { p_bio: bio } : { p_bio: bio, p_avatar_path: newPath });
      if (rpc.error) {
        if (newPath) await memberDb.storage.from("avatars").remove([newPath]);
        return fail(rpc.error.message);
      }
      if (newPath !== null && oldPath && oldPath !== newPath) await memberDb.storage.from("avatars").remove([oldPath]);
    } catch (e) { return fail("Terjadi kesalahan: " + (e && e.message ? e.message : e)); }
    row.bio = bio;
    if (newPath !== null) row.avatar_path = newPath;
    state.profiles.set(state.me.id, Object.assign({}, state.profiles.get(state.me.id) || {}, row));
    msg.textContent = "Profil tersimpan."; msg.className = "plus-msg ok";
    o.btn.disabled = false;
    decorateAll();
    renderProfile(state.profiles.get(state.me.id), true);
    var m2 = panel.querySelector(".plus-msg"); if (m2) { m2.textContent = "Profil tersimpan."; m2.className = "plus-msg ok"; }
  }

  /* ---------- pasang ---------- */
  function start() {
    var feed = $("social-chat-feed");
    if (feed) {
      new MutationObserver(function () { decorateAll(); }).observe(feed, { childList: true });
      decorateAll();
    }
    memberDb.auth.onAuthStateChange(function () { setTimeout(loadMe, 0); });
    loadMe();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
