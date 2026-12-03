
import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import cors from "cors";
import bcrypt from "bcryptjs";
import { connectToDatabase } from "./db.ts";

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(cors());
  app.use(express.json());

  let db: any;

  // Connect to MongoDB first.
  try {
    db = await connectToDatabase();
    console.log("Database connected and ready");
  } catch (error) {
    console.error("Database connection failed:", error);
    process.exit(1);
  }

  const ADMIN_EMAIL = (
    process.env.ADMIN_EMAIL || "aslam@gmail.com"
  ).toLowerCase();

  // Escape special characters in usernames and emails.
  const escapeRegex = (value: string) =>
    value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // Remove password fields before sending user data.
  const safeUser = (user: any) => {
    const {
      password,
      passwordHash,
      _id,
      ...details
    } = user;

    return {
      ...details,
      id: _id.toString()
    };
  };

  // ==========================================
  // GET USERS
  // ==========================================
  app.get("/api/users", async (req, res) => {
    try {
      const users = await db.collection("users").find({}).toArray();
      res.json(users.map(safeUser));
    } catch (error) {
      console.error("Get users error:", error);
      res.status(500).json({
        error: "Failed to fetch users"
      });
    }
  });

  // ==========================================
  // REGISTER USER
  // ==========================================
  app.post(
    ["/api/register", "/api/users/register", "/api/auth/register"],
    async (req, res) => {
      try {
        const name = String(
          req.body.name || req.body.username || ""
        ).trim();

        const email = String(
          req.body.email || ""
        ).trim().toLowerCase();

        const password = String(req.body.password || "");

        if (!name || !password) {
          return res.status(400).json({
            error: "Name and password are required"
          });
        }

        if (password.length < 6) {
          return res.status(400).json({
            error: "Password must contain at least 6 characters"
          });
        }

        // Check duplicate email.
        if (email) {
          const existingUser = await db.collection("users").findOne({
            email: {
              $regex: `^${escapeRegex(email)}$`,
              $options: "i"
            }
          });

          if (existingUser) {
            return res.status(409).json({
              error: "An account with this email already exists"
            });
          }
        }

        // Hash new passwords.
        const hashedPassword = await bcrypt.hash(password, 10);

        const role =
          email === ADMIN_EMAIL ? "admin" : "user";

        const newUser = {
          name,
          username: name,
          email,
          password: hashedPassword,
          role,
          createdAt: new Date()
        };

        const result = await db.collection("users").insertOne(newUser);

        const savedUser = {
          ...newUser,
          _id: result.insertedId
        };

        const responseUser = safeUser(savedUser);

        return res.status(201).json({
          message: "Registration successful",
          user: responseUser,
          ...responseUser
        });

      } catch (error) {
        console.error("Registration error:", error);
        res.status(500).json({
          error: "Registration failed"
        });
      }
    }
  );

  // ==========================================
  // LOGIN USER - BCRYPT
  // ==========================================
  app.post("/api/login", async (req, res) => {
    const loginIdentifier = String(
      req.body.username ||
      req.body.email ||
      req.body.name ||
      ""
    ).trim();

    const password = String(req.body.password || "");

    if (!loginIdentifier || !password) {
      return res.status(400).json({
        error: "Username and password are required"
      });
    }

    try {
      const identifierRegex = new RegExp(
        `^${escapeRegex(loginIdentifier)}$`,
        "i"
      );

      const user = await db.collection("users").findOne({
        $or: [
          { name: identifierRegex },
          { username: identifierRegex },
          { email: identifierRegex }
        ]
      });

      if (!user) {
        console.log("LOGIN DEBUG: User not found");

        return res.status(401).json({
          error: "Invalid username or password"
        });
      }

      console.log("LOGIN DEBUG: User found");

      const storedPassword =
        user.password || user.passwordHash;

      console.log(
        "LOGIN DEBUG: Password field:",
        user.password
          ? "password"
          : user.passwordHash
            ? "passwordHash"
            : "missing"
      );

      if (
        typeof storedPassword !== "string" ||
        !storedPassword
      ) {
        console.log("LOGIN DEBUG: Password missing");

        return res.status(401).json({
          error: "Invalid username or password"
        });
      }

      const isBcryptHash =
        /^\$2[aby]\$\d{2}\$/.test(storedPassword);

      console.log(
        "LOGIN DEBUG: Bcrypt format:",
        isBcryptHash ? "recognized" : "not recognized"
      );

      if (!isBcryptHash) {
        console.log("LOGIN DEBUG: Unsupported password format");

        return res.status(401).json({
          error: "Password format is not supported"
        });
      }

      const validPassword = await bcrypt.compare(
        password,
        storedPassword
      );

      console.log(
        "LOGIN DEBUG: Password matched:",
        validPassword
      );

      if (!validPassword) {
        return res.status(401).json({
          error: "Invalid username or password"
        });
      }

      // Determine role.
      const role =
        String(user.email || "").toLowerCase() === ADMIN_EMAIL
          ? "admin"
          : String(user.role || "user").toLowerCase();

      if (user.role !== role) {
        await db.collection("users").updateOne(
          { _id: user._id },
          { $set: { role } }
        );
      }

      const responseUser = safeUser({
        ...user,
        role
      });

      return res.json({
        message: "Login successful",
        user: responseUser,
        ...responseUser,
        role
      });

    } catch (error) {
      console.error("Login error:", error);

      return res.status(500).json({
        error: "Login failed"
      });
    }
  });

  // ==========================================
  // GET EXPENSES
  // ==========================================
  app.get("/api/expenses", async (req, res) => {
    try {
      const expenses = await db.collection("expenses").find({}).toArray();
      res.json(expenses);
    } catch (error) {
      console.error("Get expenses error:", error);
      res.status(500).json({
        error: "Failed to fetch expenses"
      });
    }
  });

  // ==========================================
  // ADD EXPENSE
  // ==========================================
  app.post("/api/expenses", async (req, res) => {
    try {
      const newExpense = req.body;

      const result = await db.collection("expenses").insertOne(
        newExpense
      );

      res.status(201).json({
        ...newExpense,
        _id: result.insertedId
      });

    } catch (error) {
      console.error("Add expense error:", error);
      res.status(500).json({
        error: "Failed to save expense"
      });
    }
  });

  // ==========================================
  // DELETE EXPENSE
  // ==========================================
  app.delete("/api/expenses/:id", async (req, res) => {
    const { id } = req.params;
    const { role } = req.query;

    if (role !== "admin") {
      return res.status(403).json({
        error: "Only admins can delete expenses"
      });
    }

    try {
      const { ObjectId } = await import("mongodb");

      const result = await db.collection("expenses").deleteOne({
        $or: [
          { id },
          ...(ObjectId.isValid(id)
            ? [{ _id: new ObjectId(id) }]
            : [])
        ]
      });

      if (result.deletedCount === 1) {
        return res.json({
          message: "Expense deleted successfully"
        });
      }

      return res.status(404).json({
        error: "Expense not found"
      });

    } catch (error) {
      console.error("Delete expense error:", error);
      res.status(500).json({
        error: "Failed to delete expense"
      });
    }
  });

  // ==========================================
  // FRONTEND
  // ==========================================
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: {
        middlewareMode: true
      },
      appType: "spa"
    });

    app.use(vite.middlewares);

  } else {
    const distPath = path.join(process.cwd(), "dist");

    app.use(express.static(distPath));

    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  // ==========================================
  // START SERVER
  // ==========================================
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();
