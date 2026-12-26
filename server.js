require("dotenv").config();
const express = require("express");
const path = require("path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const nodemailer = require("nodemailer");
const { PrismaClient } = require("@prisma/client");

const app = express();
const prisma = new PrismaClient();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "fallback_secret_key";

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.use("/vendor", express.static(path.join(__dirname, "node_modules")));

let mailTransporter = null;
nodemailer.createTestAccount().then((testAccount) => {
  mailTransporter = nodemailer.createTransport({
    host: "smtp.ethereal.email",
    port: 587,
    secure: false,
    auth: {
      user: testAccount.user,
      pass: testAccount.pass,
    },
  });
  console.log("📧 Тестовый почтовый сервер готов к отправке писем");
});

function sendVerificationEmailAsync(userEmail, userId, hostUrl) {
  const verifyLink = `${hostUrl}/api/verify/${userId}`;
  if (!mailTransporter) return;

  mailTransporter
    .sendMail({
      from: '"Admin App" <noreply@example.com>',
      to: userEmail,
      subject: "Confirm your registration",
      html: `<h3>Welcome!</h3><p>Click the link below to verify your email:</p><a href="${verifyLink}">${verifyLink}</a>`,
    })
    .then((info) => {
      console.log(`✉️ Письмо отправлено для ${userEmail}`);
      console.log(
        `🔗 Ссылка для просмотра письма: ${nodemailer.getTestMessageUrl(info)}`,
      );
    })
    .catch((err) => console.error("Ошибка отправки письма:", err));
}

async function authGuard(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ error: "No token provided", redirect: true });
  }

  const token = authHeader.split(" ")[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const currentUser = await prisma.user.findUnique({
      where: { id: decoded.id },
    });

    if (!currentUser || currentUser.status === "blocked") {
      return res.status(403).json({
        error: "Your account is blocked or deleted",
        redirect: true,
      });
    }

    req.user = currentUser;
    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid token", redirect: true });
  }
}

app.post("/api/register", async (req, res) => {
  const { name, email, password } = req.body;

  if (!name || !name.trim() || !email || !email.trim() || !password) {
    return res
      .status(400)
      .json({ error: "Name, email, and non-empty password are required" });
  }

  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = await prisma.user.create({
      data: {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password: hashedPassword,
        status: "unverified",
        lastLogin: new Date(),
      },
    });

    const protocol = req.headers["x-forwarded-proto"] || req.protocol;
    const hostUrl = `${protocol}://${req.get("host")}`;
    sendVerificationEmailAsync(newUser.email, newUser.id, hostUrl);

    const token = jwt.sign({ id: newUser.id }, JWT_SECRET, {
      expiresIn: "24h",
    });

    res.status(201).json({
      message: "Registration successful! A confirmation email has been sent.",
      token,
      verifyUrl: `${hostUrl}/api/verify/${newUser.id}`,
    });
  } catch (err) {
    if (err.code === "P2002") {
      return res
        .status(409)
        .json({ error: "User with this email already exists" });
    }
    console.error(err);
    res.status(500).json({ error: "Server error during registration" });
  }
});

app.post("/api/login", async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required" });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });

    if (!user) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    if (user.status === "blocked") {
      return res.status(403).json({ error: "Your account is blocked" });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLogin: new Date() },
    });

    const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: "24h" });
    res.json({ message: "Login successful", token });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error during login" });
  }
});

app.get("/api/verify/:id", async (req, res) => {
  const userId = parseInt(req.params.id, 10);
  if (isNaN(userId)) return res.status(400).send("Invalid verification link");

  try {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return res.status(404).send("User not found");

    if (user.status === "unverified") {
      await prisma.user.update({
        where: { id: userId },
        data: { status: "active" },
      });
    }

    res.send(`
      <div style="font-family: sans-serif; text-align: center; margin-top: 50px;">
        <h2>✅ Email verification processed!</h2>
        <p>Current account status: <b>${user.status === "blocked" ? "blocked" : "active"}</b></p>
        <a href="/">Return to the App</a>
      </div>
    `);
  } catch (err) {
    res.status(500).send("Verification error");
  }
});

app.get("/api/users", authGuard, async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      orderBy: [{ lastLogin: "desc" }, { id: "desc" }],
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        lastLogin: true,
        createdAt: true,
      },
    });
    res.json({
      users,
      currentUser: {
        id: req.user.id,
        name: req.user.name,
        email: req.user.email,
      },
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to load users" });
  }
});

app.post("/api/users/block", authGuard, async (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: "No users selected" });
  }

  await prisma.user.updateMany({
    where: { id: { in: ids } },
    data: { status: "blocked" },
  });

  res.json({ message: `Blocked ${ids.length} user(s)` });
});

app.post("/api/users/unblock", authGuard, async (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: "No users selected" });
  }

  await prisma.user.updateMany({
    where: { id: { in: ids } },
    data: { status: "active" },
  });

  res.json({ message: `Unblocked ${ids.length} user(s)` });
});

app.post("/api/users/delete", authGuard, async (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: "No users selected" });
  }

  await prisma.user.deleteMany({
    where: { id: { in: ids } },
  });

  res.json({ message: `Deleted ${ids.length} user(s)` });
});

app.post("/api/users/delete-unverified", authGuard, async (req, res) => {
  const result = await prisma.user.deleteMany({
    where: { status: "unverified" },
  });

  res.json({ message: `Deleted ${result.count} unverified user(s)` });
});

app.listen(PORT, () => {
  console.log(`🚀 Сервер запущен на http://localhost:${PORT}`);
});
