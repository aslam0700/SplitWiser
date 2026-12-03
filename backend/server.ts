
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
 // Login user with bcrypt verification and safe diagnostics.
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
      
      const storedPassword = user.password || user.passwordHash;

      console.log(
        "LOGIN DEBUG: Password field:",
        user.password ? "password" :
        user.passwordHash ? "passwordHash" : "missing"
      );

      if (
        typeof storedPassword !== "string" ||
        !storedPassword
      ) {
        console.log("LOGIN DEBUG: Stored password missing");
        return res.status(401).json({
          error: "Invalid username or password"
        });
      }

      const isBcryptHash = /^\$2[aby]\$\d{2}\$/.test(storedPassword);

      console.log(
        "LOGIN DEBUG: Bcrypt format:",
        isBcryptHash ? "valid-looking bcrypt format" : "not recognized"
      );

      if (!isBcryptHash) {
        console.log("LOGIN DEBUG: Password is not a recognized bcrypt hash");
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
