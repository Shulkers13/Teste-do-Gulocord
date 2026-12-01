import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { autodetectServer } from "./net";

// Se o próprio backend servir o site (um único serviço no Render), usa a mesma origem.
void autodetectServer();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
