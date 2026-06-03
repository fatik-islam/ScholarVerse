import type {
  AdminMetric,
  ConversationTurn,
  IngestionJobPreview,
  LibraryDocument,
  ModelOption,
  ResearchNote,
} from "@/lib/scholarverse/types";

export const demoDocuments: LibraryDocument[] = [
  {
    abstract:
      "An annotated Arden-style edition centered on hesitation, mourning, and theatrical self-consciousness.",
    author: "William Shakespeare",
    citationMap: {
      APA: "Shakespeare, W. (2006). Hamlet. Arden Shakespeare.",
      Chicago: "William Shakespeare, Hamlet (London: Arden Shakespeare, 2006).",
      MLA: "Shakespeare, William. Hamlet. Arden Shakespeare, 2006.",
    },
    discipline: "English Literature",
    focus: ["revenge tragedy", "melancholia", "performance"],
    id: "5c4a6401-41eb-459a-b65b-55be2d8c4f02",
    ingestionStatus: "ready",
    locationLabel: "Primary corpus / tragedy shelf",
    pageCount: 432,
    pageEnd: 124,
    pageStart: 121,
    quote:
      "How weary, stale, flat, and unprofitable seem to me all the uses of this world.",
    sectionLabel: "Act I, scene ii / soliloquy",
    sourceType: "PDF",
    title: "Hamlet",
    trustState: "verified",
    year: 2006,
  },
  {
    abstract:
      "Freud's model of melancholia as internalized loss remains central to psychoanalytic readings of tragic subjectivity.",
    author: "Sigmund Freud",
    citationMap: {
      APA: "Freud, S. (1917/1957). Mourning and melancholia. In Collected papers.",
      Chicago:
        "Sigmund Freud, 'Mourning and Melancholia,' in Collected Papers (London: Hogarth, 1957).",
      MLA: "Freud, Sigmund. 'Mourning and Melancholia.' Collected Papers, 1957.",
    },
    discipline: "Psychoanalysis",
    focus: ["melancholia", "loss", "ego formation"],
    id: "8a2fdb4b-6cf2-405b-91fa-3efde1a8b4d0",
    ingestionStatus: "ready",
    locationLabel: "Theory / psychoanalysis",
    pageCount: 64,
    pageEnd: 252,
    pageStart: 247,
    quote:
      "In melancholia, the object-loss is transformed into an ego-loss.",
    sectionLabel: "Section III / melancholia",
    sourceType: "PDF",
    title: "Mourning and Melancholia",
    trustState: "verified",
    year: 1957,
  },
  {
    abstract:
      "A critical essay that treats Hamlet's delay as a productive crisis of masculine authority and interpretive control.",
    author: "Catherine Belsey",
    citationMap: {
      APA:
        "Belsey, C. (1985). Hamlet's melancholia. In The subject of tragedy.",
      Chicago:
        "Catherine Belsey, 'Hamlet's Melancholia,' in The Subject of Tragedy (London: Methuen, 1985).",
      MLA:
        "Belsey, Catherine. 'Hamlet's Melancholia.' The Subject of Tragedy, Methuen, 1985.",
    },
    discipline: "Literary Criticism",
    focus: ["subjectivity", "gender", "psychoanalytic criticism"],
    id: "f4d5cc5d-d889-4db2-9315-47ee177b7fa0",
    ingestionStatus: "ready",
    locationLabel: "Secondary criticism / Hamlet",
    pageCount: 248,
    pageEnd: 94,
    pageStart: 89,
    quote:
      "Hamlet's hesitation is not mere weakness but the symptom of a divided symbolic position.",
    sectionLabel: "Chapter 4 / symbolic division",
    sourceType: "PDF",
    title: "Hamlet's Melancholia",
    trustState: "verified",
    year: 1985,
  },
  {
    abstract:
      "Derrida's critique of presence and writing remains a key frame for deconstructive literary analysis.",
    author: "Jacques Derrida",
    citationMap: {
      APA:
        "Derrida, J. (1976). Of grammatology (G. C. Spivak, Trans.). Johns Hopkins University Press.",
      Chicago:
        "Jacques Derrida, Of Grammatology, trans. Gayatri Chakravorty Spivak (Baltimore: Johns Hopkins University Press, 1976).",
      MLA:
        "Derrida, Jacques. Of Grammatology. Translated by Gayatri Chakravorty Spivak, Johns Hopkins UP, 1976.",
    },
    discipline: "Theory",
    focus: ["deconstruction", "writing", "presence"],
    id: "da6293d5-4cb8-43de-90fe-ea738e16ac14",
    ingestionStatus: "ready",
    locationLabel: "Theory / deconstruction",
    pageCount: 360,
    pageEnd: 26,
    pageStart: 23,
    quote:
      "There is no linguistic sign before writing.",
    sectionLabel: "Part I / writing before speech",
    sourceType: "PDF",
    title: "Of Grammatology",
    trustState: "verified",
    year: 1976,
  },
  {
    abstract:
      "Foucault's analysis of discourse, discipline, and institutional power informs comparative theoretical work in the humanities.",
    author: "Michel Foucault",
    citationMap: {
      APA:
        "Foucault, M. (1977). Discipline and punish: The birth of the prison. Pantheon.",
      Chicago:
        "Michel Foucault, Discipline and Punish: The Birth of the Prison (New York: Pantheon, 1977).",
      MLA:
        "Foucault, Michel. Discipline and Punish: The Birth of the Prison. Pantheon, 1977.",
    },
    discipline: "Theory",
    focus: ["power", "discourse", "institutionality"],
    id: "cfe66bbd-d63e-4981-8b96-8ef9bcb6e6d5",
    ingestionStatus: "ready",
    locationLabel: "Theory / power studies",
    pageCount: 334,
    pageEnd: 194,
    pageStart: 189,
    quote:
      "Power produces; it produces reality; it produces domains of objects and rituals of truth.",
    sectionLabel: "Part Three / discipline",
    sourceType: "PDF",
    title: "Discipline and Punish",
    trustState: "verified",
    year: 1977,
  },
  {
    abstract:
      "A field-shaping study that frames postcolonial ecocriticism through uneven environmental histories and extractive violence.",
    author: "Graham Huggan and Helen Tiffin",
    citationMap: {
      APA:
        "Huggan, G., & Tiffin, H. (2010). Postcolonial ecocriticism: Literature, animals, environment. Routledge.",
      Chicago:
        "Graham Huggan and Helen Tiffin, Postcolonial Ecocriticism: Literature, Animals, Environment (London: Routledge, 2010).",
      MLA:
        "Huggan, Graham, and Helen Tiffin. Postcolonial Ecocriticism: Literature, Animals, Environment. Routledge, 2010.",
    },
    discipline: "Postcolonial Studies",
    focus: ["ecocriticism", "coloniality", "environmental justice"],
    id: "127d17e0-bb0c-4555-ac8a-dbe4d8104ab5",
    ingestionStatus: "indexing",
    locationLabel: "Critical clusters / ecocriticism",
    pageCount: 264,
    pageEnd: 18,
    pageStart: 15,
    quote:
      "Postcolonial ecocriticism must account for the unequal distribution of ecological risk.",
    sectionLabel: "Introduction / uneven ecologies",
    sourceType: "EPUB",
    title: "Postcolonial Ecocriticism",
    trustState: "reviewing",
    year: 2010,
  },
];

export const demoNotes: ResearchNote[] = [
  {
    body:
      "Frame Hamlet's melancholy as a conflict between filial obligation and unresolved ego-loss. The strongest evidence comes from Act I plus Freud's terminology.",
    documentId: "5c4a6401-41eb-459a-b65b-55be2d8c4f02",
    id: "9f47ad87-d5eb-4eb7-9e68-8be0d70677ea",
    tag: "literature review",
    title: "Core thesis angle",
  },
  {
    body:
      "Research gap: most articles use Freud or Lacan, but fewer map melancholy to theatrical temporality and surveillance together.",
    id: "be503487-fae7-43ee-af6f-d95d5c99f7b7",
    tag: "gap analysis",
    title: "Possible PhD contribution",
  },
  {
    body:
      "Need a comparative paragraph on Derrida versus Foucault for theory methodology class. Focus on archive, discourse, and institutional mediation.",
    documentId: "cfe66bbd-d63e-4981-8b96-8ef9bcb6e6d5",
    id: "6ef0f51d-d669-4fd6-97aa-a0f535e572e2",
    tag: "seminar note",
    title: "Theory comparison",
  },
];

export const demoAdminMetrics: AdminMetric[] = [
  {
    changeLabel: "+12 this week",
    id: "docs",
    label: "Indexed sources",
    tone: "strong",
    value: "184",
  },
  {
    changeLabel: "96.2% verified",
    id: "citations",
    label: "Traceable citations",
    tone: "strong",
    value: "11.4k",
  },
  {
    changeLabel: "p95 382 ms",
    id: "retrieval",
    label: "Hybrid retrieval latency",
    tone: "neutral",
    value: "0.38s",
  },
  {
    changeLabel: "0.8% flagged",
    id: "hallucination",
    label: "Hallucination review rate",
    tone: "risk",
    value: "8 / 1k",
  },
];

export const demoIngestionJobs: IngestionJobPreview[] = [
  {
    documentTitle: "Postcolonial Ecocriticism",
    eta: "4 min remaining",
    id: "3df83e37-f739-4d44-b6d6-2f8b38bb05b9",
    stage: "OCR + semantic segmentation",
    status: "processing",
  },
  {
    documentTitle: "Victorian Women Writers Anthology",
    eta: "Queued behind 2 jobs",
    id: "946d0af0-32af-4dad-a59a-0854ac96ef3b",
    stage: "Awaiting worker",
    status: "queued",
  },
];

export const demoModels: ModelOption[] = [
  {
    host: "vLLM",
    label: "Qwen 2.5 32B Instruct",
    purpose: "chat",
    value: "Qwen/Qwen2.5-32B-Instruct",
  },
  {
    host: "vLLM",
    label: "Llama 3.1 70B Instruct",
    purpose: "chat",
    value: "meta-llama/Llama-3.1-70B-Instruct",
  },
  {
    host: "vLLM",
    label: "BGE-M3 Embeddings",
    purpose: "embedding",
    value: "BAAI/bge-m3",
  },
];

export const demoActivityFeed = [
  "Psychoanalytic corpus re-ranked 42 Hamlet passages with citation verification enabled.",
  "A queued EPUB job detected duplicate chapters and merged 17 repeated segments.",
  "Admin review marked the latest ecocriticism bibliography export as ready for MLA submission.",
];

export const demoInitialTurn: ConversationTurn = {
  citations: [],
  content:
    "## Thesis\nHamlet's psychoanalytic instability is legible as a drama of internalized loss rather than simple indecision.\n\n## Evidence\nThe play's early soliloquies stage exhaustion, disgust, and self-surveillance. Freud's account of melancholia clarifies why the lost object reappears as injury to the self.\n\n## Interpretation\nA psychoanalytic reading does not erase political or theatrical concerns; it explains how they become affectively charged.\n\n## Counterarguments\nPurely moral or political readings can explain delay, but they underdescribe the recurrent language of contamination and self-division.\n\n## Research Gaps\nThere is room to connect melancholy with performance temporality and institutional observation across tragedy criticism.",
  createdAt: "2026-05-22T18:00:00.000Z",
  grounding: null,
  id: "9e2538b5-1f5d-4b16-8f8b-3e0f08c231c4",
  model: "scholarverse-demo-rag",
  retrievalHits: [],
  role: "assistant",
  sections: [],
  uncertainty: null,
};
