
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

  // Get users without passwords
  app.get("/api/users", async (req, res) => {
    try {
      const users = await db.collection("users").find({}).toArray();

      const safeUsers = users.map((user: any) => {
        const { password, _id, ...otherDetails } = user;
        return {
          ...otherDetails,
          id: _id.toString()
        };
      });

      res.json(safeUsers);
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: "Failed to fetch users" });
    }
  });

  // Login
  app.post("/api/login", async (req, res) => {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({
        error: "Username and password are required"
      });
    }

    try {
      const user = await db.collection("users").findOne({
        name: {
          $regex: new RegExp(`^${username.trim()}$`, "i")
        }
      });

      if (!user) {
        return res.status(401).json({
          error: "Invalid username or password"
        });
      }

      const validPassword = await bcrypt.compare(
        password,
        user.password
      );

      if (!validPassword) {
        return res.status(401).json({
          error: "Invalid username or password"
        });
      }

      const role =
        user.email?.toLowerCase() === "aslam@gmail.com"
          ? "admin"
          : "user";

      await db.collection("users").updateOne(
        { _id: user._id },
        { $set: { role } }
      );

      const { password: hiddenPassword, _id, ...safeUser } = user;

      res.json({
        ...safeUser,
        id: _id.toString(),
        role
      });
    } catch (error) {
      console.error("Login error:", error);
      res.status(500).json({ error: "Login failed" });
    }
  });

  // Get expenses
  app.get("/api/expenses", async (req, res) => {
    try {
      const expenses = await db.collection("expenses").find({}).toArray();
      res.json(expenses);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch expenses" });
    }
  });

  // Add expense
  app.post("/api/expenses", async (req, res) => {
    try {
      const newExpense = req.body;
      const result = await db.collection("expenses").insertOne(newExpense);

      res.status(201).json({
        ...newExpense,
        _id: result.insertedId
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to save expense" });
    }
  });

  // Delete expense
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
          ...(ObjectId.isValid(id) ? [{ _id: new ObjectId(id) }] : [])
        ]
      });

      if (result.deletedCount === 1) {
        res.json({ message: "Expense deleted successfully" });
      } else {
        res.status(404).json({ error: "Expense not found" });
      }
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: "Failed to delete expense" });
    }
  });

  // Frontend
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
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
