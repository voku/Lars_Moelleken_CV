import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import { CheckTool } from "./CheckTool";

createRoot(document.getElementById("cv-check-tool")!).render(
  <StrictMode>
    <CheckTool locale={document.documentElement.lang === "en" ? "en" : "de"} />
  </StrictMode>,
);
