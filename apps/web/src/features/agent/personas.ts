import { Bot, GraduationCap, Users, type LucideIcon } from "lucide-react";
import type { AgentPersona } from "@trend/shared-types";

/** The agent personas the user can pick. Labels and descriptions are English i18n keys (see i18n/locales/agent.ts). */
export const AGENT_PERSONA_OPTIONS: ReadonlyArray<{ id: AgentPersona; label: string; description: string; icon: LucideIcon }> = [
  { id: "assistant", label: "Balanced assistant", description: "Direct, neutral answers with a helpful next step.", icon: Bot },
  { id: "peer", label: "Research buddy", description: "A friendly fellow researcher who brainstorms with you, asks follow-up questions and suggests small next steps.", icon: Users },
  { id: "expert", label: "Research expert", description: "A senior advisor with a broad view: the big picture of the field, a critical comparison of approaches, and promising directions.", icon: GraduationCap },
];
