import type { ResearchTaskId, ResearchTaskOption } from "@/lib/scholarverse/types";

export const researchTaskOptions: ResearchTaskOption[] = [
  {
    description: "Open-ended source-grounded academic analysis.",
    id: "general-analysis",
    label: "General analysis",
    placeholder: "Ask an academic question...",
    promptTemplate: "",
  },
  {
    description: "Synthesize sources into a literature review structure.",
    id: "literature-review",
    label: "Literature review",
    placeholder: "Build a literature review on...",
    promptTemplate:
      "Generate a source-grounded literature review on [topic]. Organize it by debate, theme, or method instead of summarizing sources one by one.",
  },
  {
    description: "Generate defensible research topic directions.",
    id: "thesis-topics",
    label: "Thesis topics",
    placeholder: "Generate thesis topic ideas on...",
    promptTemplate:
      "Propose strong thesis topic directions on [topic] using only the current corpus. For each topic, explain the corpus support, likely research question, and scope risk.",
  },
  {
    description: "Draft a research proposal frame from the corpus.",
    id: "proposal-draft",
    label: "Proposal draft",
    placeholder: "Draft a proposal on...",
    promptTemplate:
      "Draft a research proposal on [topic] from the indexed corpus. Include problem, rationale, provisional argument, likely corpus, and feasibility limits.",
  },
  {
    description: "Recommend methods that fit the indexed sources.",
    id: "methodology",
    label: "Methodology",
    placeholder: "Suggest a methodology for...",
    promptTemplate:
      "Suggest a methodology for [topic] using the indexed corpus. Explain why the method fits the sources, what evidence it can test, and what limitations remain.",
  },
  {
    description: "Detect underexplored tensions and missing evidence.",
    id: "research-gaps",
    label: "Research gaps",
    placeholder: "Find research gaps in...",
    promptTemplate:
      "Identify research gaps in [topic] strictly from the current corpus. Distinguish between what the corpus covers, what it hints at, and what is still missing.",
  },
  {
    description: "Prepare likely defense questions and strong answers.",
    id: "viva-prep",
    label: "Viva prep",
    placeholder: "Prepare viva questions for...",
    promptTemplate:
      "Prepare viva questions and model answers for [topic] using only the indexed corpus. Focus on likely methodological, theoretical, and evidentiary challenges.",
  },
];

export function getResearchTask(taskId: ResearchTaskId) {
  return (
    researchTaskOptions.find((task) => task.id === taskId) ??
    researchTaskOptions[0]
  );
}

export function buildResearchTaskContract(taskId: ResearchTaskId) {
  switch (taskId) {
    case "literature-review":
      return [
        "Task workflow: LITERATURE REVIEW.",
        "- Cluster the sources into debates, themes, methods, or schools.",
        "- Name convergences and disagreements explicitly.",
        "- End by stating what the corpus still cannot settle.",
      ].join("\n");
    case "thesis-topics":
      return [
        "Task workflow: THESIS TOPICS.",
        "- Produce multiple topic directions, not one.",
        "- Tie each direction to concrete source support.",
        "- Flag scope or feasibility risks clearly.",
      ].join("\n");
    case "proposal-draft":
      return [
        "Task workflow: PROPOSAL DRAFT.",
        "- Frame the problem, rationale, method, and likely chapter arc.",
        "- Keep claims provisional and evidence-bound.",
        "- Mark where the corpus is too thin for certainty.",
      ].join("\n");
    case "methodology":
      return [
        "Task workflow: METHODOLOGY.",
        "- Recommend methods that are justified by the indexed sources.",
        "- Explain fit, evidence type, and limitations.",
        "- Do not recommend methods unsupported by the corpus context.",
      ].join("\n");
    case "research-gaps":
      return [
        "Task workflow: RESEARCH GAPS.",
        "- Separate covered areas from underexplored ones.",
        "- Explain why the gap matters and what evidence would strengthen it.",
        "- Avoid inventing gaps that the corpus does not imply.",
      ].join("\n");
    case "viva-prep":
      return [
        "Task workflow: VIVA PREP.",
        "- Generate likely examiner questions and source-grounded answers.",
        "- Include methodological and evidentiary pressure points.",
        "- Highlight answers that remain partial because the corpus is limited.",
      ].join("\n");
    case "general-analysis":
    default:
      return [
        "Task workflow: GENERAL ANALYSIS.",
        "- Answer directly, then ground the reasoning in the retrieved evidence.",
        "- Distinguish evidence, interpretation, and uncertainty.",
      ].join("\n");
  }
}
