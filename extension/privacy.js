// Fills in the text, and the server address that is in use now.
import "./localize.js";
import { getApiUrl } from "./server.js";

try {
  document.getElementById("currentServer").textContent = await getApiUrl();
} catch (error) {
  console.error(error);
}
