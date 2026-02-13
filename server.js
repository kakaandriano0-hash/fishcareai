import "dotenv/config";
import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import pool from "./db.js";

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "1mb" }));
app.use(express.static("public"));

const signToken = (payload) =>
  jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: "7d" });

const authRequired = (req, res, next) => {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Unauthorized" });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: "Invalid token" });
  }
};

const adminOnly = (req, res, next) => {
  if (req.user?.role !== "admin") return res.status(403).json({ error: "Admin only" });
  next();
};

const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || "").trim());

/* ================== SEED ADMIN (panggil sekali) ================== */
app.get("/api/seed-admin", async (req, res) => {
  try {
    const email = "admin@fishcare.id";
    const [ex] = await pool.query("SELECT id FROM users WHERE email=?", [email]);
    if (ex.length) return res.send("Admin sudah ada.");

    const hash = await bcrypt.hash("admin123", 10);
    await pool.query(
      "INSERT INTO users(name,age,location,email,password_hash,role,is_active) VALUES (?,?,?,?,?,'admin',1)",
      ["Admin FishCare", 30, "Kantor", email, hash]
    );

    res.send("✅ Admin dibuat: admin@fishcare.id / admin123");
  } catch (e) {
    console.error(e);
    res.status(500).send("Gagal seed admin.");
  }
});

/* ================== REGISTER ================== */
app.post("/api/register", async (req, res) => {
  try {
    const { name, age, location, email, password } = req.body || {};

    if (!name || !age || !location || !email || !password) {
      return res.status(400).json({ error: "Lengkapi semua data." });
    }
    if (!isEmail(email)) return res.status(400).json({ error: "Format email tidak valid." });

    const ageNum = Number(age);
    if (!Number.isFinite(ageNum) || ageNum < 5 || ageNum > 120) {
      return res.status(400).json({ error: "Usia tidak valid." });
    }
    if (String(password).length < 4) {
      return res.status(400).json({ error: "Password minimal 4 karakter." });
    }

    const e = String(email).trim().toLowerCase();
    const [exists] = await pool.query("SELECT id FROM users WHERE email=?", [e]);
    if (exists.length) return res.status(409).json({ error: "Email sudah terdaftar." });

    const hash = await bcrypt.hash(password, 10);
    await pool.query(
      "INSERT INTO users(name,age,location,email,password_hash,role,is_active) VALUES (?,?,?,?,?,'user',1)",
      [String(name).trim(), ageNum, String(location).trim(), e, hash]
    );

    res.json({ ok: true });
  } catch (err) {
    console.error("REGISTER ERROR:", err);
    res.status(500).json({ error: "Register gagal (server)." });
  }
});

/* ================== LOGIN ================== */
app.post("/api/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: "Email & password wajib." });
    if (!isEmail(email)) return res.status(400).json({ error: "Format email tidak valid." });

    const e = String(email).trim().toLowerCase();
    const [rows] = await pool.query(
      "SELECT id,name,email,password_hash,role,is_active FROM users WHERE email=?",
      [e]
    );
    if (!rows.length) return res.status(401).json({ error: "Login gagal." });

    const user = rows[0];
    if (Number(user.is_active) === 0) return res.status(403).json({ error: "Akun dinonaktifkan admin." });

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ error: "Login gagal." });

    const token = signToken({ id: user.id, name: user.name, email: user.email, role: user.role });
    res.json({ token, name: user.name, role: user.role });
  } catch (err) {
    console.error("LOGIN ERROR:", err);
    res.status(500).json({ error: "Login gagal (server)." });
  }
});

/* ================== RESET PASSWORD (USER: email terdaftar + password baru) ================== */
app.post("/api/reset-by-email", async (req, res) => {
  try {
    const { email, newPassword } = req.body || {};
    if (!email || !newPassword) return res.status(400).json({ error: "Lengkapi data." });
    if (!isEmail(email)) return res.status(400).json({ error: "Format email tidak valid." });
    if (String(newPassword).length < 4) return res.status(400).json({ error: "Password minimal 4 karakter." });

    const e = String(email).trim().toLowerCase();
    const [[u]] = await pool.query("SELECT id FROM users WHERE email=? AND role='user'", [e]);
    if (!u) return res.status(400).json({ error: "Email tidak terdaftar sebagai user." });

    const hash = await bcrypt.hash(String(newPassword), 10);
    await pool.query("UPDATE users SET password_hash=? WHERE id=?", [hash, u.id]);

    res.json({ ok: true });
  } catch (err) {
    console.error("RESET-BY-EMAIL ERROR:", err);
    res.status(500).json({ error: "Gagal reset password (server)." });
  }
});

/* ================== HISTORY ================== */
app.get("/api/history", authRequired, async (req, res) => {
  try {
    const userId = req.user.id;
    const [rows] = await pool.query(
      "SELECT role, message, DATE_FORMAT(created_at, '%H:%i') AS time FROM chats WHERE user_id=? ORDER BY id ASC",
      [userId]
    );
    res.json({ items: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Gagal ambil history." });
  }
});

/* ================== CHAT (REAL GROQ) ================== */
app.post("/api/chat", authRequired, async (req, res) => {
  try {
    const userId = req.user.id;
    const { prompt } = req.body || {};
    if (!prompt || typeof prompt !== "string") return res.status(400).json({ error: "Prompt wajib." });

    // user nonaktif tidak boleh chat
    if (req.user.role !== "admin") {
      const [[u]] = await pool.query("SELECT is_active FROM users WHERE id=?", [userId]);
      if (u && Number(u.is_active) === 0) return res.status(403).json({ error: "Akun dinonaktifkan admin." });
    }

    const [[persona]] = await pool.query("SELECT system_prompt,max_tokens,temperature FROM persona WHERE id=1");

    // konteks last 8 messages
    const [last] = await pool.query(
      "SELECT role,message FROM chats WHERE user_id=? ORDER BY id DESC LIMIT 8",
      [userId]
    );

    const messages = [
      { role: "system", content: persona.system_prompt },
      ...last.reverse().map(m => ({
        role: m.role === "ai" ? "assistant" : "user",
        content: m.message
      })),
      { role: "user", content: prompt.trim() }
    ];

    const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "llama-3.1-8b-instant",
        messages,
        temperature: persona.temperature,
        max_tokens: persona.max_tokens
      })
    });

    const data = await groqRes.json();
    if (!groqRes.ok) {
      console.error("GROQ ERROR:", data);
      return res.status(500).json({ error: data?.error?.message || "Groq API error" });
    }

    const answer = data?.choices?.[0]?.message?.content || "Tidak ada jawaban.";

    await pool.query("INSERT INTO chats (user_id, role, message) VALUES (?, 'user', ?)", [userId, prompt.trim()]);
    await pool.query("INSERT INTO chats (user_id, role, message) VALUES (?, 'ai', ?)", [userId, answer]);

    res.json({ answer });
  } catch (err) {
    console.error("CHAT ERROR:", err);
    res.status(500).json({ error: "Chat gagal (server)." });
  }
});

/* ================== ADMIN: PERSONA ================== */
app.get("/api/admin/persona", authRequired, adminOnly, async (req, res) => {
  try {
    const [[p]] = await pool.query("SELECT * FROM persona WHERE id=1");
    res.json(p);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Gagal ambil persona." });
  }
});

app.post("/api/admin/persona", authRequired, adminOnly, async (req, res) => {
  try {
    const { system_prompt, max_tokens, temperature } = req.body || {};
    if (!system_prompt || String(system_prompt).trim().length < 10) {
      return res.status(400).json({ error: "Prompt minimal 10 karakter." });
    }
    const mt = Number(max_tokens);
    const temp = Number(temperature);
    if (!Number.isFinite(mt) || mt < 32 || mt > 4096) return res.status(400).json({ error: "max_tokens 32–4096" });
    if (!Number.isFinite(temp) || temp < 0 || temp > 1) return res.status(400).json({ error: "temperature 0–1" });

    await pool.query(
      "UPDATE persona SET system_prompt=?, max_tokens=?, temperature=? WHERE id=1",
      [String(system_prompt).trim(), mt, temp]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Gagal simpan persona." });
  }
});

/* ================== ADMIN: USERS + status + reset pw ================== */
app.get("/api/admin/users", authRequired, adminOnly, async (req, res) => {
  const [rows] = await pool.query(`
    SELECT id,name,email,age,location,role,is_active,created_at
    FROM users
    ORDER BY role DESC, created_at ASC
  `);
  res.json({ users: rows });
});


app.post("/api/admin/user-toggle", authRequired, adminOnly, async (req, res) => {
  const { userId, is_active } = req.body;

  const [[u]] = await pool.query("SELECT role FROM users WHERE id=?", [userId]);
  if (!u) return res.status(404).json({ error: "User tidak ditemukan" });

  if (u.role === "admin") {
    return res.status(400).json({ error: "Admin tidak boleh dinonaktifkan" });
  }

  await pool.query("UPDATE users SET is_active=? WHERE id=?", [
    is_active,
    userId
  ]);
  res.json({ ok: true });
});


app.post("/api/admin/reset-password", authRequired, adminOnly, async (req, res) => {
  const { userId, newPassword } = req.body;

  if (!newPassword || newPassword.length < 4) {
    return res.status(400).json({ error: "Password minimal 4 karakter" });
  }

  const hash = await bcrypt.hash(newPassword, 10);
  await pool.query("UPDATE users SET password_hash=? WHERE id=?", [
    hash,
    userId
  ]);

  res.json({ ok: true });
});


app.listen(PORT, () => console.log(`✅ FishCare AI: http://localhost:${PORT}`));
