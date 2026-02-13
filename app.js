const API = "/api";
const $ = (id) => document.getElementById(id);

const store = {
  get token(){ return localStorage.getItem("token") || ""; },
  set token(v){ localStorage.setItem("token", v || ""); },
  get role(){ return localStorage.getItem("role") || ""; },
  set role(v){ localStorage.setItem("role", v || ""); },
  get name(){ return localStorage.getItem("name") || ""; },
  set name(v){ localStorage.setItem("name", v || ""); },
  clear(){
    localStorage.removeItem("token");
    localStorage.removeItem("role");
    localStorage.removeItem("name");
  }
};

async function api(url, options = {}){
  const headers = options.headers || {};
  if (!headers["Content-Type"] && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }
  if (store.token) headers["Authorization"] = `Bearer ${store.token}`;

  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data;
}

function gotoHomeByRole(){
  if (!store.token) return (location.href = "/login.html");
  if (store.role === "admin") return (location.href = "/admin.html");
  return (location.href = "/chat.html");
}

function logout(){
  store.clear();
  location.href = "/";
}

function nowTime(){
  return new Date().toLocaleString("id-ID", { hour:"2-digit", minute:"2-digit" });
}
function escapeHTML(s){
  return String(s ?? "")
    .replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
    .replaceAll('"',"&quot;").replaceAll("'","&#039;");
}

/* ================= LOGIN ================= */
async function login(){
  $("err") && ($("err").textContent = "");
  try{
    const email = $("email").value.trim();
    const password = $("password").value;

    const data = await api(`${API}/login`, {
      method:"POST",
      body: JSON.stringify({ email, password })
    });

    store.token = data.token;
    store.role = data.role;
    store.name = data.name;

    gotoHomeByRole();
  }catch(e){
    if ($("err")) $("err").textContent = e.message || "Login gagal";
  }
}

/* ================= REGISTER ================= */
async function register(){
  $("err") && ($("err").textContent = "");
  try{
    const name = $("name").value.trim();
    const age = $("age").value.trim();
    const locationTxt = $("location").value.trim();
    const email = $("email").value.trim();
    const password = $("password").value;

    await api(`${API}/register`, {
      method:"POST",
      body: JSON.stringify({ name, age, location: locationTxt, email, password })
    });

    alert("✅ Registrasi berhasil. Silakan login.");
    location.href="/login.html";
  }catch(e){
    if ($("err")) $("err").textContent = e.message || "Register gagal";
  }
}

/* ================= RESET BY EMAIL (USER) ================= */
async function resetByEmail(){
  $("err") && ($("err").textContent = "");
  $("msg") && ($("msg").textContent = "");
  try{
    const email = $("email").value.trim();
    const newPassword = $("pw").value;
    const data = await api(`${API}/reset-by-email`, {
      method:"POST",
      body: JSON.stringify({ email, newPassword })
    });
    $("msg").textContent = data.ok ? "✅ Password berhasil diubah. Silakan login." : "Gagal.";
    setTimeout(()=> location.href="/login.html", 900);
  }catch(e){
    $("err").textContent = e.message;
  }
}

/* ================= CHAT RENDER ================= */
function renderChat(containerId, role, text, time){
  const wrap = document.getElementById(containerId);
  if (!wrap) return;

  const row = document.createElement("div");
  row.className = `row ${role === "user" ? "user" : "ai"}`;

  const bubble = document.createElement("div");
  bubble.className = "bubble";

  if (role === "ai" || role === "assistant") {
    bubble.innerHTML = marked.parse(text || "");
  } else {
    bubble.textContent = text || "";
  }

  const meta = document.createElement("div");
  meta.className = "meta";
  meta.textContent = time || nowTime();

  const inner = document.createElement("div");
  inner.appendChild(bubble);
  inner.appendChild(meta);

  row.appendChild(inner);
  wrap.appendChild(row);
  wrap.scrollTop = wrap.scrollHeight;
}


async function loadHistory(){
  $("chat").innerHTML = "";
  const data = await api(`${API}/history`, { method:"GET" });
  if (!data.items?.length){
    renderChat("chat","ai",
`Halo! Saya FishCare AI 🐟
Tulis kondisi budidaya kamu (jenis ikan, gejala, pH/suhu/DO jika ada).`,
      nowTime()
    );
    return;
  }
  data.items.forEach(m => renderChat("chat", m.role, m.message, m.time));
}

async function sendChat(){
  const ta = $("prompt");
  const text = ta.value.trim();
  if (!text) return;

  ta.value = "";
  renderChat("chat","user", text, nowTime());
  renderChat("chat","ai", "AI sedang berpikir…", nowTime());

  try{
    const data = await api(`${API}/chat`, {
      method:"POST",
      body: JSON.stringify({ prompt: text })
    });

    // hapus bubble thinking terakhir
    const aiRows = document.querySelectorAll("#chat .row.ai");
    const lastAi = aiRows[aiRows.length - 1];
    if (lastAi) lastAi.remove();

    renderChat("chat","ai", data.answer || "Tidak ada jawaban.", nowTime());
  }catch(e){
    const aiRows = document.querySelectorAll("#chat .row.ai");
    const lastAi = aiRows[aiRows.length - 1];
    if (lastAi) lastAi.remove();

    renderChat("chat","ai", `Error: ${e.message}`, nowTime());
  }
}

/* ================= ADMIN ================= */
function showTab(which){
  $("tabPersona").classList.toggle("active", which === "persona");
  $("tabUsers").classList.toggle("active", which === "users");
  $("tabChat").classList.toggle("active", which === "chat");

  $("personaPanel").classList.toggle("hidden", which !== "persona");
  $("usersPanel").classList.toggle("hidden", which !== "users");
  $("chatPanel").classList.toggle("hidden", which !== "chat");
}

async function loadPersona(){
  const p = await api(`${API}/admin/persona`, { method:"GET" });
  $("system_prompt").value = p.system_prompt || "";
  $("max_tokens").value = p.max_tokens ?? 512;
  $("temperature").value = p.temperature ?? 0.4;
  $("personaStatus").textContent = `Update: ${p.updated_at || "-"}`;
  $("mtHelp").textContent = `Saat ini: ${$("max_tokens").value}`;
  $("tempHelp").textContent = `Saat ini: ${Number($("temperature").value).toFixed(2)}`;
}

async function savePersona(){
  $("personaStatus").textContent = "Menyimpan...";
  try{
    await api(`${API}/admin/persona`, {
      method:"POST",
      body: JSON.stringify({
        system_prompt: $("system_prompt").value,
        max_tokens: Number($("max_tokens").value),
        temperature: Number($("temperature").value)
      })
    });
    await loadPersona();
    $("personaStatus").textContent = "✅ Persona tersimpan.";
  }catch(e){
    $("personaStatus").textContent = `❌ ${e.message}`;
  }
}

async function loadUsers(){
  const data = await api("/api/admin/users", { method:"GET" });
  const users = data.users || [];

  $("usersBody").innerHTML = users.map(u => {
    const isAdmin = u.role === "admin";
    const active = Number(u.is_active) === 1;

    return `
      <tr>
        <td>${escapeHTML(u.name)}</td>
        <td>${escapeHTML(u.email)}</td>
        <td>
          <span class="pill ${isAdmin ? "pillAdmin":"pillUser"}">
            ${u.role.toUpperCase()}
          </span>
        </td>
        <td>
          ${
            isAdmin
              ? `<span class="pill pillAdmin">SELALU AKTIF</span>`
              : `<span class="pill ${active ? "pillOn":"pillOff"}">
                   ${active ? "Aktif":"Nonaktif"}
                 </span>`
          }
        </td>
        <td style="white-space:nowrap">
          ${
            !isAdmin
              ? `<button class="btn" onclick="toggleUser(${u.id}, ${active ? 0 : 1})">
                   ${active ? "Nonaktifkan":"Aktifkan"}
                 </button>`
              : ``
          }
          <button class="btn primary"
            onclick="resetUserPassword(${u.id}, '${escapeHTML(u.email)}')">
            Reset Password
          </button>
        </td>
      </tr>
    `;
  }).join("");
}


async function toggleUser(id, status){
  await api(`${API}/admin/user-toggle`, {
    method:"POST",
    body: JSON.stringify({ userId: id, is_active: status })
  });
  await loadUsers();
}

async function resetUserPassword(id, email){
  const pw = prompt(`Password baru untuk ${email}: (min 4 karakter)`);
  if (!pw) return;
  await api(`${API}/admin/reset-password`, {
    method:"POST",
    body: JSON.stringify({ userId: id, newPassword: pw })
  });
  alert("✅ Password user direset.");
}

/* ================= INIT ================= */
document.addEventListener("DOMContentLoaded", async () => {
  // Landing page buttons
  $("goLogin")?.addEventListener("click", ()=> location.href="/login.html");
  $("goRegister")?.addEventListener("click", ()=> location.href="/register.html");

  // login
  if (document.body.classList.contains("page-login")){
    $("btnLogin")?.addEventListener("click", login);
    $("password")?.addEventListener("keydown", (e)=>{ if(e.key==="Enter") login(); });
  }

  // register
  if (document.body.classList.contains("page-register")){
    $("btnRegister")?.addEventListener("click", register);
    $("password")?.addEventListener("keydown", (e)=>{ if(e.key==="Enter") register(); });
  }

  // forgot
  if (document.body.classList.contains("page-forgot")){
    $("btnReset")?.addEventListener("click", resetByEmail);
  }

  // chat user
  if (document.body.classList.contains("page-chat")){
    if (!store.token) return (location.href="/login.html");
    if (store.role === "admin") return (location.href="/admin.html");

    $("who").textContent = store.name || "User";
    $("avatar").textContent = (store.name?.[0] || "U").toUpperCase();
    $("btnLogout")?.addEventListener("click", logout);

    $("btnSend")?.addEventListener("click", sendChat);
    $("prompt")?.addEventListener("keydown", (e)=>{
      if (e.key === "Enter" && !e.shiftKey){ e.preventDefault(); sendChat(); }
    });

    // copy/export/clear
    $("btnCopy")?.addEventListener("click", async ()=>{
      const txt = $("chat").innerText;
      await navigator.clipboard.writeText(txt);
      alert("✅ Chat disalin.");
    });
    $("btnClear")?.addEventListener("click", async ()=>{
      $("chat").innerHTML = "";
      renderChat("chat","ai","Chat dibersihkan. Tanyakan lagi ya 🐟", nowTime());
    });
    $("btnExport")?.addEventListener("click", ()=>{
      const txt = $("chat").innerText;
      const blob = new Blob([txt], { type:"text/plain;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "fishcare_chat.txt";
      a.click();
      URL.revokeObjectURL(a.href);
    });
    

    await loadHistory();
  }

  // admin
  if (document.body.classList.contains("page-admin")){
    if (!store.token) return (location.href="/login.html");
    if (store.role !== "admin") return (location.href="/chat.html");

    $("adminName").textContent = store.name || "Admin";
    $("adminWho").textContent = store.name || "Admin";
    $("adminAvatar").textContent = (store.name?.[0] || "A").toUpperCase();

    $("btnLogout")?.addEventListener("click", logout);

    $("tabPersona")?.addEventListener("click", async ()=>{ showTab("persona"); await loadPersona(); });
    $("tabUsers")?.addEventListener("click", async ()=>{ showTab("users"); await loadUsers(); });
    $("tabChat")?.addEventListener("click", async ()=>{
      showTab("chat");
      $("chat").innerHTML = "";
      renderChat("chat","ai","Halo Admin 🐟 Silakan test persona di sini.", nowTime());
    });

    $("max_tokens")?.addEventListener("input", ()=> $("mtHelp").textContent = `Saat ini: ${$("max_tokens").value}`);
    $("temperature")?.addEventListener("input", ()=> $("tempHelp").textContent = `Saat ini: ${Number($("temperature").value).toFixed(2)}`);

    $("btnSavePersona")?.addEventListener("click", savePersona);

    // admin chat uses same sendChat
    $("btnSend")?.addEventListener("click", sendChat);
    $("prompt")?.addEventListener("keydown", (e)=>{
      if (e.key === "Enter" && !e.shiftKey){ e.preventDefault(); sendChat(); }
    });

    showTab("persona");
    await loadPersona();
  }
});
