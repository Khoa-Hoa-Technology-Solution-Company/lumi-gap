import { AppRoutes } from "./routes/app-routes";
import { ConfirmationDialog } from "./components/confirmation-dialog";
import { MistBackground } from "./components/layout/mist-background";
import { ViewTransitionLinks } from "./components/view-transition-links";

export default function App() {
  return <><MistBackground /><ViewTransitionLinks /><AppRoutes /><ConfirmationDialog /></>;
}
