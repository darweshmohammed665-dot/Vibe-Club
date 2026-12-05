import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const portalDir = path.resolve(__dirname, 'second-team-club-portal');
const distDir = path.resolve(__dirname, 'dist');
const staticDir = fs.existsSync(portalDir) ? portalDir : distDir;
const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');

// Expose Firebase client configuration for the static vanilla JS portal
app.get('/firebase-applet-config.json', (_req, res) => {
  if (!fs.existsSync(firebaseConfigPath)) {
    res.status(404).json({ error: 'Firebase configuration not found.' });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(firebaseConfigPath);
});

// Serve static club portal
app.use(express.static(staticDir, { extensions: ['html'] }));

app.get('/', (_req, res) => {
  res.sendFile(path.join(staticDir, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Club portal static server running on http://0.0.0.0:${PORT}`);
});
