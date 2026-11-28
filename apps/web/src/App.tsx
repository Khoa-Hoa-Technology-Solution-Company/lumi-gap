import { AppRoutes } from "./routes/app-routes";
import { ConfirmationDialog } from "./components/confirmation-dialog";
import { AmbientBackground } from "./components/layout/ambient-background";

export default function App() {
  return <><AmbientBackground /><AppRoutes /><ConfirmationDialog /></>;
}
