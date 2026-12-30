/** The real backend, on its own port so the everyday one on :8000 is left alone. */
import { spawn } from "node:child_process";
import { connect } from "node:net";
import path from "node:path";

const BACKEND = path.resolve(import.meta.dirname, "../../backend");
const PORT = 8010;
export const API = `http://127.0.0.1:${PORT}`;

export async function serve() {
  // Checked first: another server on this port would answer in this one's place.
  if (await portTaken()) throw new Error(`Port ${PORT} is taken. Stop what runs there (ss -ltnp | grep ${PORT}) and record again.`);
  // uv runs the server as a child, so the whole group is stopped together.
  const server = spawn("uv", ["run", "uvicorn", "job_assistant.main:app", "--host", "127.0.0.1", "--port", String(PORT), "--log-level", "warning"],
    { cwd: BACKEND, env: { ...process.env, BILLING_ENABLED: "false" }, stdio: ["ignore", "ignore", "inherit"], detached: true });
  const stop = () => {
    if (server.exitCode === null) process.kill(-server.pid!);
  };
  for (let i = 0; i < 200; i++) {
    if (server.exitCode !== null) throw new Error("The backend stopped. Is backend/.env filled in?");
    if (await portTaken()) return stop;
    await new Promise((r) => setTimeout(r, 100));
  }
  stop();
  throw new Error("The backend did not start");
}

function portTaken() {
  return new Promise<boolean>((resolve) => {
    const socket = connect(PORT, "127.0.0.1");
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("error", () => resolve(false));
  });
}
