import { AppRoutes } from "./routes/app-routes";
import { ConfirmationDialog } from "./components/confirmation-dialog";
import { AmbientBackground } from "./components/layout/ambient-background";
import { LiquidPointer } from "./components/layout/liquid-pointer";
import { ViewTransitionLinks } from "./components/view-transition-links";

export default function App() {
  return <><AmbientBackground /><LiquidPointer /><ViewTransitionLinks /><AppRoutes /><ConfirmationDialog /></>;
}
