import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import Success from "./Success";
import PayerAcompte from "./PayerAcompte";
const path = window.location.pathname;
const Component = path === "/success" ? Success : path === "/payer-acompte" ? PayerAcompte : App;
createRoot(document.getElementById("root")).render(<Component />);
