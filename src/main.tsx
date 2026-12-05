import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ClerkProvider, useAuth } from "@clerk/clerk-react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { ConvexReactClient } from "convex/react";
import "./index.css";
import App from "./App.tsx";

const convexUrl = import.meta.env.VITE_CONVEX_URL as string | undefined;
const clerkPubKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as
  | string
  | undefined;

function showFatal(message: string) {
  const root = document.getElementById("root");
  if (root) {
    root.innerHTML = `<div style="font-family:system-ui;padding:2rem;max-width:40rem"><h1>AlphaTest failed to start</h1><pre style="white-space:pre-wrap;background:#fee2e2;padding:1rem;border-radius:8px">${message}</pre><p style="color:#5a6f78">On Vercel, set <code>VITE_CLERK_PUBLISHABLE_KEY</code> and <code>VITE_CONVEX_URL</code> for Production, then redeploy. Vite embeds these at build time.</p></div>`;
  }
}

if (!convexUrl) {
  const message = "Missing VITE_CONVEX_URL";
  showFatal(message);
  throw new Error(message);
}
if (!clerkPubKey) {
  const message =
    "Missing VITE_CLERK_PUBLISHABLE_KEY (use the Vite env name, not NEXT_PUBLIC_…)";
  showFatal(message);
  throw new Error(message);
}

const convex = new ConvexReactClient(convexUrl);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ClerkProvider publishableKey={clerkPubKey}>
      <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
        <App />
      </ConvexProviderWithClerk>
    </ClerkProvider>
  </StrictMode>,
);
