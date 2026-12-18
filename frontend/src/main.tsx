import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@fontsource-variable/manrope";
import "./index.css";
import App from "./App";
import AccountLink from "./AccountLink";
const client = new QueryClient();
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <QueryClientProvider client={client}>
      {["/reset-password", "/accept-invitation"].includes(location.pathname) ? (
        <AccountLink />
      ) : (
        <App />
      )}
    </QueryClientProvider>
  </BrowserRouter>,
);
