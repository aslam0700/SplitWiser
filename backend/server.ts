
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

  const escapeRegex = (value: string) =>
    value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // Never send passwords to the frontend.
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

  // Get users.
  app.get("/api/users", async (req, res) => {
    try {
      const users = await db.collection("users").find({}).toArray();
      res.json(users.map(safeUser));
    } catch (error) {
      console.error("Get users error:", error);
      res.status(500).json({ error: "Failed to fetch users" });
    }
  });

  // Register user.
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

        // Always hash new passwords.
        const hashedPassword = await bcrypt.hash(password, 10);

        const role = email === ADMIN_EMAIL ? "admin" : "user";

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

        res.status(201).json({
          message: "Registration successful",
          user: safeUser(savedUser),
          ...safeUser(savedUser)
        });
      } catch (error) {
        console.error("Registration error:", error);
        res.status(500).json({
          error: "Registration failed"
        });
      }
    }
  );

  // Login user.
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
        return res.status(401).json({
          error: "Invalid username or password"
        });
      }

      const storedPassword = user.password || user.passwordHash;

      if (typeof storedPassword !== "string" || !storedPassword) {
        return res.status(401).json({
          error: "Invalid username or password"
        });
      }

      // Detect bcrypt hashes.
      const isBcryptHash = /^\$2[aby]\$\d{2}\$/.test(storedPassword);

      let validPassword = false;

      if (isBcryptHash) {
        // Existing encrypted password.
        validPassword = await bcrypt.compare(
          password,
          storedPassword
        );
      } else {
        // Temporary support for old plain-text passwords.
        validPassword = password === storedPassword;
      }

      if (!validPassword) {
        return res.status(401).json({
          error: "Invalid username or password"
        });
      }

      // Determine user role.
      const role =
        String(user.email || "").toLowerCase() === ADMIN_EMAIL
          ? "admin"
          : String(user.role || "user").toLowerCase();

      const updateFields: any = {};
      const unsetFields: any = {};

      // Automatically migrate plain-text passwords to bcrypt.
      if (!isBcryptHash) {
        updateFields.password = await bcrypt.hash(password, 10);
        unsetFields.passwordHash = "";
        console.log("Legacy password securely migrated for a user");
      }

      if (user.role !== role) {
        updateFields.role = role;
      }

      const updateOperation: any = {};

      if (Object.keys(updateFields).length > 0) {
        updateOperation.$set = updateFields;
      }

      if (
        Object.keys(unsetFields).length > 0 &&
        user.passwordHash
      ) {
        updateOperation.$unset = unsetFields;
      }

      if (Object.keys(updateOperation).length > 0) {
        await db.collection("users").updateOne(
          { _id: user._id },
          updateOperation
        );
      }

      const responseUser = safeUser({
        ...user,
        role
      });

      res.json({
        message: "Login successful",
        user: responseUser,
        ...responseUser,
        role
      });

    } catch (error) {
      console.error("Login error:", error);
      res.status(500).json({
        error: "Login failed"
      });
    }
  });

  // Get expenses.
  app.get("/api/expenses", async (req, res) => {
    try {
      const expenses = await db.collection("expenses").find({}).toArray();
      res.json(expenses);
    } catch (error) {
      console.error("Get expenses error:", error);
      res.status(500).json({ error: "Failed to fetch expenses" });
    }
  });

  // Add expense.
  app.post("/api/expenses", async (req, res) => {
    try {
      const newExpense = req.body;
      const result = await db.collection("expenses").insertOne(newExpense);

      res.status(201).json({
        ...newExpense,
        _id: result.insertedId
      });
    } catch (error) {
      console.error("Add expense error:", error);
      res.status(500).json({ error: "Failed to save expense" });
    }
  });

  // Delete expense.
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
        res.json({
          message: "Expense deleted successfully"
        });
      } else {
        res.status(404).json({
          error: "Expense not found"
        });
      }
    } catch (error) {
      console.error("Delete expense error:", error);
      res.status(500).json({
        error: "Failed to delete expense"
      });
    }
  });

  // Frontend.
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();
