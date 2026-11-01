import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/figtree/latin-ext-400.css";
import "@fontsource/figtree/latin-ext-500.css";
import "@fontsource/figtree/latin-ext-600.css";
import "@fontsource/figtree/latin-ext-700.css";
import "@fontsource/figtree/latin-400.css";
import "@fontsource/figtree/latin-500.css";
import "@fontsource/figtree/latin-600.css";
import "@fontsource/figtree/latin-700.css";
import Connection from "./Connection";
import "./styles.css";

const root = document.getElementById("root");
if (root)
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <Connection />
    </React.StrictMode>,
  );
