import { Link } from "react-router-dom";
import { useI18n } from "@/i18n";
import { projectSectionHref } from "./workspace-common";

/** The `question` value that opens the full plan ready to write a first research question. */
export const NEW_QUESTION = "new";

/** Shown while a project has no research question: the way to one goes through the papers it includes. */
export function QuestionGuide({ projectId }: { projectId: string }) {
  const { t } = useI18n();
  const steps: Array<[string, string, string]> = [
    ["Add and screen papers", "Keep the papers that fit what you want to explore.", projectSectionHref(projectId, "papers")],
    ["Look for research gaps", "Run it on at least 2 included papers, then check the evidence.", projectSectionHref(projectId, "gaps")],
    ["Settle the question", "Support a gap to turn it into the research question.", projectSectionHref(projectId, "gaps", { research: "questions" })],
  ];
  return <section className="about-project-question-guide" aria-labelledby="question-guide-heading">
    <h3 id="question-guide-heading">{t("No research question yet")}</h3>
    <p>{t("What you have now is a starting direction. The research question comes from the papers you read:")}</p>
    <ol>{steps.map(([label, hint, href]) => <li key={label}><Link to={href}>{t(label)}</Link><span>{t(hint)}</span></li>)}</ol>
    <p>{t("Already sure of your question?")} <Link to={projectSectionHref(projectId, "plan", { question: NEW_QUESTION })}>{t("Write it yourself")}</Link></p>
  </section>;
}
