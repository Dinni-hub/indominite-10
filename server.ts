import express from "express";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import nodemailer from "nodemailer";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '20mb' })); // Increase limit for images

  // Gemini AI OCR API
  app.post("/api/ocr", async (req, res) => {
    const { base64Data, mimeType, prompt, responseSchema } = req.body;
    
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ success: false, error: "GEMINI_API_KEY is not configured on server" });
    }

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: [
          {
            parts: [
              { inlineData: { data: base64Data, mimeType: mimeType } },
              { text: prompt }
            ]
          }
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: responseSchema
        }
      });

      let text = response.text || "";
      
      // Clean up markdown code blocks if present
      if (text.includes("```")) {
        const matches = text.match(/```(?:json)?([\s\S]*?)```/);
        if (matches && matches[1]) {
          text = matches[1].trim();
        }
      }
      
      try {
        const jsonData = JSON.parse(text);
        res.json({ success: true, data: jsonData });
      } catch (parseError) {
        console.error("JSON Parse Error:", text);
        res.status(500).json({ success: false, error: "AI returned invalid JSON format", details: text });
      }
    } catch (error: any) {
      console.error("Gemini Server Error:", error);
      res.status(500).json({ 
        success: false, 
        error: error.message || "Failed to process image with AI",
        details: error.toString()
      });
    }
  });

  // Email API
  app.post("/api/send-email", async (req, res) => {
    const { subject, text, html } = req.body;
    console.log("Received email request. Subject:", subject);
    console.log("Email user (from env):", process.env.EMAIL_USER);
    
    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
      console.error("Missing EMAIL_USER or EMAIL_PASS");
      return res.status(500).json({ success: false, error: "Missing email configuration" });
    }
    
    const transporter = nodemailer.createTransport({
      service: "gmail",
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    });

    try {
      const info = await transporter.sendMail({
        from: process.env.EMAIL_USER,
        to: process.env.EMAIL_USER, // Send to owner
        subject,
        text,
        html,
      });
      console.log("Email sent successfully:", info.messageId);
      res.json({ success: true, messageId: info.messageId });
    } catch (error) {
      console.error("Email error details:", error);
      res.status(500).json({ success: false, error: "Failed to send email", details: error instanceof Error ? error.message : String(error) });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const path = await import("path");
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
