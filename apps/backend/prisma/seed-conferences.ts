import "../src/config/load-env.js";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getPrisma, disconnectPostgres } from "../src/infrastructure/database/prisma.js";

/**
 * Starter catalogue of conference calls for papers.
 *
 * Every entry is marked `datesConfirmed: false`: the deadlines are ESTIMATED from each conference's previous
 * cycle and the CORE ranks come from CORE2023. Admins must check the official CFP and confirm the entry
 * (PATCH /conferences/:id with { datesConfirmed: true, markVerified: true }) before relying on it.
 * Existing rows (same slug) are never overwritten, so admin corrections survive re-running the seed.
 */
const ESTIMATE_NOTE = "Dates estimated from the previous edition; check the official call for papers.";
const AOE = "T23:59:00-12:00"; // Anywhere on Earth, the usual CFP convention

type Seed = {
  slug: string; acronym: string; name: string; edition: number; websiteUrl: string;
  city?: string; country?: string; format?: "IN_PERSON" | "HYBRID" | "VIRTUAL";
  researchAreas: string[]; topics: string[]; paperTypes: string[]; pageLimit?: string;
  coreRank?: "A*" | "A" | "B" | "C"; scopusIndexed: boolean; indexing: string[]; publisher?: string;
  abstractDeadline?: string; submissionDeadline: string; notificationDate?: string; eventStartDate?: string; eventEndDate?: string;
};

const CONFERENCES: Seed[] = [
  {
    slug: "icml-2027", acronym: "ICML", name: "International Conference on Machine Learning", edition: 2027,
    websiteUrl: "https://icml.cc", country: "TBA", researchAreas: ["Machine Learning", "Artificial Intelligence"],
    topics: ["Deep learning", "Reinforcement learning", "Optimization", "Probabilistic methods", "Learning theory", "Trustworthy machine learning", "Large language models", "Applications of machine learning"],
    paperTypes: ["FULL", "POSTER"], pageLimit: "8 pages + references", coreRank: "A*", scopusIndexed: false, indexing: ["DBLP"], publisher: "PMLR",
    abstractDeadline: `2027-01-22${AOE}`, submissionDeadline: `2027-01-29${AOE}`, notificationDate: "2027-05-01", eventStartDate: "2027-07-12", eventEndDate: "2027-07-18",
  },
  {
    slug: "ijcai-2027", acronym: "IJCAI", name: "International Joint Conference on Artificial Intelligence", edition: 2027,
    websiteUrl: "https://www.ijcai.org", country: "TBA", researchAreas: ["Artificial Intelligence", "Machine Learning"],
    topics: ["Machine learning", "Knowledge representation and reasoning", "Natural language processing", "Computer vision", "Multi-agent systems", "Planning and scheduling", "AI for social good", "Constraint satisfaction"],
    paperTypes: ["FULL", "DEMO", "DOCTORAL"], pageLimit: "7 pages + 2 references", coreRank: "A*", scopusIndexed: true, indexing: ["SCOPUS", "DBLP"], publisher: "IJCAI Organization",
    abstractDeadline: `2027-01-11${AOE}`, submissionDeadline: `2027-01-18${AOE}`, notificationDate: "2027-04-20", eventStartDate: "2027-08-14", eventEndDate: "2027-08-20",
  },
  {
    slug: "acl-2027", acronym: "ACL", name: "Annual Meeting of the Association for Computational Linguistics", edition: 2027,
    websiteUrl: "https://www.aclweb.org", country: "TBA", researchAreas: ["Natural Language Processing", "Artificial Intelligence"],
    topics: ["Large language models", "Machine translation", "Information extraction", "Question answering", "Dialogue systems", "Multilingual NLP", "Low-resource languages", "Sentiment analysis", "Summarization"],
    paperTypes: ["FULL", "SHORT", "DEMO", "INDUSTRY"], pageLimit: "8 pages (long), 4 pages (short)", coreRank: "A*", scopusIndexed: false, indexing: ["DBLP"], publisher: "ACL Anthology",
    submissionDeadline: `2027-02-15${AOE}`, notificationDate: "2027-05-15", eventStartDate: "2027-07-26", eventEndDate: "2027-07-31",
  },
  {
    slug: "emnlp-2027", acronym: "EMNLP", name: "Conference on Empirical Methods in Natural Language Processing", edition: 2027,
    websiteUrl: "https://www.aclweb.org", country: "TBA", researchAreas: ["Natural Language Processing"],
    topics: ["Large language models", "Retrieval-augmented generation", "Information retrieval", "Machine translation", "Multilingual NLP", "Low-resource languages", "Evaluation of NLP systems", "Computational social science"],
    paperTypes: ["FULL", "SHORT", "DEMO", "INDUSTRY"], pageLimit: "8 pages (long), 4 pages (short)", coreRank: "A*", scopusIndexed: false, indexing: ["DBLP"], publisher: "ACL Anthology",
    submissionDeadline: `2027-05-19${AOE}`, notificationDate: "2027-08-20", eventStartDate: "2027-11-08", eventEndDate: "2027-11-12",
  },
  {
    slug: "kdd-2027", acronym: "KDD", name: "ACM SIGKDD Conference on Knowledge Discovery and Data Mining", edition: 2027,
    websiteUrl: "https://kdd.org", country: "TBA", researchAreas: ["Data Mining", "Machine Learning"],
    topics: ["Data mining", "Graph mining", "Recommender systems", "Time series analysis", "Anomaly detection", "Large-scale machine learning", "Applied data science", "Federated learning"],
    paperTypes: ["FULL", "INDUSTRY"], pageLimit: "9 pages + references", coreRank: "A*", scopusIndexed: true, indexing: ["SCOPUS", "ACM_DL", "DBLP", "EI"], publisher: "ACM",
    submissionDeadline: `2027-02-08${AOE}`, notificationDate: "2027-05-16", eventStartDate: "2027-08-08", eventEndDate: "2027-08-12",
  },
  {
    slug: "sigir-2027", acronym: "SIGIR", name: "International ACM SIGIR Conference on Research and Development in Information Retrieval", edition: 2027,
    websiteUrl: "https://sigir.org", country: "TBA", researchAreas: ["Information Retrieval", "Natural Language Processing"],
    topics: ["Search and ranking", "Recommender systems", "Retrieval-augmented generation", "Query understanding", "Evaluation of information retrieval", "Conversational search", "Fairness in retrieval"],
    paperTypes: ["FULL", "SHORT", "DEMO", "DOCTORAL"], pageLimit: "9 pages (full), 4 pages (short)", coreRank: "A*", scopusIndexed: true, indexing: ["SCOPUS", "ACM_DL", "DBLP"], publisher: "ACM",
    abstractDeadline: `2027-01-14${AOE}`, submissionDeadline: `2027-01-21${AOE}`, notificationDate: "2027-04-04", eventStartDate: "2027-07-11", eventEndDate: "2027-07-15",
  },
  {
    slug: "iccv-2027", acronym: "ICCV", name: "IEEE/CVF International Conference on Computer Vision", edition: 2027,
    websiteUrl: "https://iccv.thecvf.com", country: "TBA", researchAreas: ["Computer Vision", "Machine Learning"],
    topics: ["Image recognition", "Object detection", "Segmentation", "3D vision", "Video understanding", "Generative models", "Vision and language", "Medical image analysis"],
    paperTypes: ["FULL", "WORKSHOP"], pageLimit: "8 pages + references", coreRank: "A*", scopusIndexed: true, indexing: ["SCOPUS", "IEEE_XPLORE", "DBLP", "EI"], publisher: "IEEE",
    submissionDeadline: `2027-03-07${AOE}`, notificationDate: "2027-06-25", eventStartDate: "2027-10-17", eventEndDate: "2027-10-23",
  },
  {
    slug: "miccai-2027", acronym: "MICCAI", name: "Medical Image Computing and Computer Assisted Intervention", edition: 2027,
    websiteUrl: "https://miccai.org", country: "TBA", researchAreas: ["Medical Imaging", "Computer Vision", "Healthcare AI"],
    topics: ["Medical image analysis", "Segmentation", "Computer-aided diagnosis", "Image-guided intervention", "Digital pathology", "Deep learning for healthcare"],
    paperTypes: ["FULL", "WORKSHOP"], pageLimit: "8 pages + 2 references", coreRank: "A", scopusIndexed: true, indexing: ["SCOPUS", "SPRINGER", "DBLP", "EI"], publisher: "Springer LNCS",
    abstractDeadline: `2027-02-26${AOE}`, submissionDeadline: `2027-03-05${AOE}`, notificationDate: "2027-06-15", eventStartDate: "2027-09-26", eventEndDate: "2027-09-30",
  },
  {
    slug: "aied-2027", acronym: "AIED", name: "International Conference on Artificial Intelligence in Education", edition: 2027,
    websiteUrl: "https://iaied.org", country: "TBA", researchAreas: ["Education Technology", "Artificial Intelligence"],
    topics: ["Intelligent tutoring systems", "Learning analytics", "Educational data mining", "Large language models in education", "Assessment and feedback", "Student modeling"],
    paperTypes: ["FULL", "SHORT", "POSTER", "DOCTORAL", "INDUSTRY"], pageLimit: "12 pages (full), 6 pages (short)", coreRank: "A", scopusIndexed: true, indexing: ["SCOPUS", "SPRINGER", "DBLP"], publisher: "Springer LNCS/LNAI",
    abstractDeadline: `2027-01-29${AOE}`, submissionDeadline: `2027-02-05${AOE}`, notificationDate: "2027-04-02", eventStartDate: "2027-07-12", eventEndDate: "2027-07-16",
  },
  {
    slug: "ccs-2027", acronym: "CCS", name: "ACM Conference on Computer and Communications Security", edition: 2027,
    websiteUrl: "https://www.sigsac.org/ccs.html", country: "TBA", researchAreas: ["Cybersecurity", "Privacy"],
    topics: ["Network security", "Applied cryptography", "Privacy-preserving machine learning", "Software security", "Blockchain security", "Web security", "Malware analysis"],
    paperTypes: ["FULL"], pageLimit: "12 pages + appendices", coreRank: "A*", scopusIndexed: true, indexing: ["SCOPUS", "ACM_DL", "DBLP"], publisher: "ACM",
    submissionDeadline: `2027-01-14${AOE}`, notificationDate: "2027-04-15", eventStartDate: "2027-10-18", eventEndDate: "2027-10-22",
  },
  {
    slug: "ase-2027", acronym: "ASE", name: "IEEE/ACM International Conference on Automated Software Engineering", edition: 2027,
    websiteUrl: "https://conf.researchr.org/series/ase", country: "TBA", researchAreas: ["Software Engineering"],
    topics: ["Program analysis", "Software testing", "AI for software engineering", "Code generation with large language models", "Program repair", "Software maintenance"],
    paperTypes: ["FULL", "SHORT", "DEMO", "DOCTORAL", "INDUSTRY"], pageLimit: "10 pages + 2 references", coreRank: "A*", scopusIndexed: true, indexing: ["SCOPUS", "IEEE_XPLORE", "ACM_DL", "DBLP"], publisher: "IEEE/ACM",
    abstractDeadline: `2027-05-22${AOE}`, submissionDeadline: `2027-05-29${AOE}`, notificationDate: "2027-08-10", eventStartDate: "2027-11-08", eventEndDate: "2027-11-12",
  },
  {
    slug: "uist-2027", acronym: "UIST", name: "ACM Symposium on User Interface Software and Technology", edition: 2027,
    websiteUrl: "https://uist.acm.org", country: "TBA", researchAreas: ["Human-Computer Interaction"],
    topics: ["Interaction techniques", "Novel input devices", "AR and VR interfaces", "Human-AI interaction", "Fabrication", "Accessibility"],
    paperTypes: ["FULL", "POSTER", "DEMO", "DOCTORAL"], coreRank: "A*", scopusIndexed: true, indexing: ["SCOPUS", "ACM_DL", "DBLP"], publisher: "ACM",
    submissionDeadline: `2027-04-02${AOE}`, notificationDate: "2027-06-25", eventStartDate: "2027-10-10", eventEndDate: "2027-10-13",
  },
  {
    slug: "interspeech-2027", acronym: "INTERSPEECH", name: "Annual Conference of the International Speech Communication Association", edition: 2027,
    websiteUrl: "https://www.isca-archive.org", country: "TBA", researchAreas: ["Speech Processing", "Natural Language Processing"],
    topics: ["Speech recognition", "Speech synthesis", "Speaker recognition", "Spoken language understanding", "Low-resource languages", "Paralinguistics"],
    paperTypes: ["FULL"], pageLimit: "4 pages + 1 references", coreRank: "A", scopusIndexed: true, indexing: ["SCOPUS", "DBLP"], publisher: "ISCA",
    submissionDeadline: `2027-03-01${AOE}`, notificationDate: "2027-06-01", eventStartDate: "2027-08-23", eventEndDate: "2027-08-27",
  },
  {
    slug: "vldb-2027-dec", acronym: "VLDB", name: "International Conference on Very Large Data Bases (PVLDB vol. 20, monthly deadline)", edition: 2027,
    websiteUrl: "https://www.vldb.org", country: "TBA", researchAreas: ["Databases", "Data Management"],
    topics: ["Query processing", "Data management for machine learning", "Vector databases", "Distributed systems", "Data integration", "Graph databases"],
    paperTypes: ["FULL", "INDUSTRY", "DEMO"], pageLimit: "12 pages + references", coreRank: "A*", scopusIndexed: true, indexing: ["SCOPUS", "DBLP"], publisher: "VLDB Endowment",
    submissionDeadline: "2026-12-01T17:00:00-08:00", eventStartDate: "2027-08-30", eventEndDate: "2027-09-03",
  },
  {
    slug: "ecai-2027", acronym: "ECAI", name: "European Conference on Artificial Intelligence", edition: 2027,
    websiteUrl: "https://www.eurai.org", country: "TBA", researchAreas: ["Artificial Intelligence"],
    topics: ["Machine learning", "Knowledge representation and reasoning", "Multi-agent systems", "Natural language processing", "Explainable AI", "AI ethics"],
    paperTypes: ["FULL", "DEMO"], pageLimit: "7 pages + references", coreRank: "A", scopusIndexed: true, indexing: ["SCOPUS", "DBLP"], publisher: "IOS Press (FAIA)",
    abstractDeadline: `2027-04-19${AOE}`, submissionDeadline: `2027-04-26${AOE}`, notificationDate: "2027-07-10", eventStartDate: "2027-10-23", eventEndDate: "2027-10-29",
  },
  {
    slug: "infocom-2028", acronym: "INFOCOM", name: "IEEE International Conference on Computer Communications", edition: 2028,
    websiteUrl: "https://infocom.info", country: "TBA", researchAreas: ["Computer Networks", "Internet of Things"],
    topics: ["Wireless networks", "Edge computing", "Internet of Things", "Network security", "Machine learning for networking", "5G and 6G"],
    paperTypes: ["FULL", "POSTER", "DEMO"], pageLimit: "9 pages + 1 references", coreRank: "A*", scopusIndexed: true, indexing: ["SCOPUS", "IEEE_XPLORE", "EI", "DBLP"], publisher: "IEEE",
    abstractDeadline: `2027-07-24${AOE}`, submissionDeadline: `2027-07-31${AOE}`, notificationDate: "2027-12-01", eventStartDate: "2028-05-01", eventEndDate: "2028-05-04",
  },
  {
    slug: "icip-2027", acronym: "ICIP", name: "IEEE International Conference on Image Processing", edition: 2027,
    websiteUrl: "https://www.ieee-icip.org", country: "TBA", researchAreas: ["Image Processing", "Computer Vision"],
    topics: ["Image restoration", "Image and video coding", "Computational imaging", "Biomedical imaging", "Deep learning for image processing"],
    paperTypes: ["FULL"], pageLimit: "4 pages + 1 references", coreRank: "B", scopusIndexed: true, indexing: ["SCOPUS", "IEEE_XPLORE", "EI"], publisher: "IEEE",
    submissionDeadline: `2027-02-03${AOE}`, notificationDate: "2027-05-28", eventStartDate: "2027-09-19", eventEndDate: "2027-09-22",
  },
  {
    slug: "ijcnn-2027", acronym: "IJCNN", name: "International Joint Conference on Neural Networks", edition: 2027,
    websiteUrl: "https://www.ijcnn.org", country: "TBA", researchAreas: ["Machine Learning", "Neural Networks"],
    topics: ["Deep learning", "Neural network theory", "Spiking neural networks", "Neuromorphic computing", "Applications of neural networks", "Time series analysis"],
    paperTypes: ["FULL", "POSTER"], pageLimit: "8 pages", coreRank: "B", scopusIndexed: true, indexing: ["SCOPUS", "IEEE_XPLORE", "EI"], publisher: "IEEE",
    submissionDeadline: `2027-01-31${AOE}`, notificationDate: "2027-03-31", eventStartDate: "2027-06-27", eventEndDate: "2027-07-02",
  },
  {
    slug: "ieee-bigdata-2027", acronym: "IEEE BigData", name: "IEEE International Conference on Big Data", edition: 2027,
    websiteUrl: "https://bigdataieee.org", country: "TBA", researchAreas: ["Big Data", "Data Mining"],
    topics: ["Big data analytics", "Data mining", "Scalable machine learning", "Data management", "Big data applications", "Privacy and security of big data"],
    paperTypes: ["FULL", "SHORT", "WORKSHOP", "INDUSTRY"], pageLimit: "10 pages (full)", coreRank: "B", scopusIndexed: true, indexing: ["SCOPUS", "IEEE_XPLORE", "EI"], publisher: "IEEE",
    submissionDeadline: `2027-08-25${AOE}`, notificationDate: "2027-10-20", eventStartDate: "2027-12-15", eventEndDate: "2027-12-18",
  },
  {
    slug: "aciids-2027", acronym: "ACIIDS", name: "Asian Conference on Intelligent Information and Database Systems", edition: 2027,
    websiteUrl: "https://aciids.pwr.edu.pl", country: "TBA", researchAreas: ["Artificial Intelligence", "Databases"],
    topics: ["Intelligent information systems", "Machine learning", "Natural language processing", "Computer vision", "Database systems", "Decision support systems"],
    paperTypes: ["FULL", "SHORT"], pageLimit: "12 pages (LNAI)", coreRank: "B", scopusIndexed: true, indexing: ["SCOPUS", "SPRINGER", "DBLP", "EI"], publisher: "Springer LNAI/CCIS",
    submissionDeadline: `2026-12-15${AOE}`, notificationDate: "2027-01-20", eventStartDate: "2027-04-14", eventEndDate: "2027-04-16",
  },
  {
    slug: "mapr-2027", acronym: "MAPR", name: "International Conference on Multimedia Analysis and Pattern Recognition", edition: 2027,
    websiteUrl: "https://mapr.uit.edu.vn", country: "Vietnam", researchAreas: ["Computer Vision", "Multimedia"],
    topics: ["Pattern recognition", "Multimedia retrieval", "Image recognition", "Video understanding", "Vietnamese language processing", "Deep learning applications"],
    paperTypes: ["FULL"], pageLimit: "6 pages (IEEE)", scopusIndexed: true, indexing: ["SCOPUS", "IEEE_XPLORE"], publisher: "IEEE",
    submissionDeadline: `2027-04-30${AOE}`, notificationDate: "2027-06-15", eventStartDate: "2027-08-12", eventEndDate: "2027-08-14",
  },
  {
    slug: "atc-2027", acronym: "ATC", name: "International Conference on Advanced Technologies for Communications", edition: 2027,
    websiteUrl: "https://atc-conf.org", country: "Vietnam", researchAreas: ["Telecommunications", "Computer Networks"],
    topics: ["Wireless communications", "Signal processing", "Internet of Things", "Network security", "Machine learning for communications"],
    paperTypes: ["FULL"], pageLimit: "6 pages (IEEE)", scopusIndexed: true, indexing: ["SCOPUS", "IEEE_XPLORE"], publisher: "IEEE",
    submissionDeadline: `2027-06-30${AOE}`, notificationDate: "2027-08-31", eventStartDate: "2027-10-16", eventEndDate: "2027-10-18",
  },
  {
    slug: "nics-2027", acronym: "NICS", name: "NAFOSTED Conference on Information and Computer Science", edition: 2027,
    websiteUrl: "https://nafosted-nics.org", country: "Vietnam", researchAreas: ["Computer Science", "Artificial Intelligence"],
    topics: ["Machine learning", "Natural language processing", "Computer vision", "Information security", "Software engineering", "Data science"],
    paperTypes: ["FULL"], pageLimit: "6 pages (IEEE)", scopusIndexed: true, indexing: ["SCOPUS", "IEEE_XPLORE"], publisher: "IEEE",
    submissionDeadline: `2027-07-31${AOE}`, notificationDate: "2027-09-30", eventStartDate: "2027-12-01", eventEndDate: "2027-12-03",
  },
  {
    slug: "kse-2027", acronym: "KSE", name: "International Conference on Knowledge and Systems Engineering", edition: 2027,
    websiteUrl: "https://kse.org.vn", country: "Vietnam", researchAreas: ["Artificial Intelligence", "Knowledge Engineering"],
    topics: ["Knowledge representation", "Machine learning", "Natural language processing", "Vietnamese language processing", "Recommender systems", "Intelligent systems"],
    paperTypes: ["FULL", "SHORT"], pageLimit: "6 pages (IEEE)", scopusIndexed: true, indexing: ["SCOPUS", "IEEE_XPLORE"], publisher: "IEEE",
    submissionDeadline: `2027-07-15${AOE}`, notificationDate: "2027-09-01", eventStartDate: "2027-10-28", eventEndDate: "2027-10-30",
  },
  {
    slug: "soict-2027", acronym: "SoICT", name: "International Symposium on Information and Communication Technology", edition: 2027,
    websiteUrl: "https://soict.org", country: "Vietnam", researchAreas: ["Computer Science", "Information Technology"],
    topics: ["Artificial intelligence", "Software engineering", "Computer networks", "Information security", "Large language models", "Data science"],
    paperTypes: ["FULL", "SHORT", "POSTER"], pageLimit: "12-15 pages (Springer CCIS)", scopusIndexed: true, indexing: ["SCOPUS", "SPRINGER"], publisher: "Springer CCIS",
    submissionDeadline: `2027-08-20${AOE}`, notificationDate: "2027-10-10", eventStartDate: "2027-12-12", eventEndDate: "2027-12-14",
  },
  {
    slug: "rivf-2027", acronym: "RIVF", name: "International Conference on Computing and Communication Technologies", edition: 2027,
    websiteUrl: "https://rivf.org", country: "Vietnam", researchAreas: ["Computer Science", "Telecommunications"],
    topics: ["Machine learning", "Computer vision", "Natural language processing", "Networking", "Cybersecurity", "Healthcare informatics"],
    paperTypes: ["FULL"], pageLimit: "6 pages (IEEE)", scopusIndexed: true, indexing: ["SCOPUS", "IEEE_XPLORE"], publisher: "IEEE",
    submissionDeadline: `2027-08-31${AOE}`, notificationDate: "2027-10-15", eventStartDate: "2027-12-18", eventEndDate: "2027-12-20",
  },
  // Already closed: kept so the "include closed" view and statistics have something to show.
  {
    slug: "aaai-2027", acronym: "AAAI", name: "AAAI Conference on Artificial Intelligence", edition: 2027,
    websiteUrl: "https://aaai.org", country: "TBA", researchAreas: ["Artificial Intelligence", "Machine Learning"],
    topics: ["Machine learning", "Knowledge representation and reasoning", "Natural language processing", "Computer vision", "Multi-agent systems", "AI for social impact"],
    paperTypes: ["FULL", "DEMO", "DOCTORAL"], pageLimit: "7 pages + references", coreRank: "A*", scopusIndexed: true, indexing: ["SCOPUS", "DBLP"], publisher: "AAAI Press",
    abstractDeadline: `2026-07-25${AOE}`, submissionDeadline: `2026-08-01${AOE}`, notificationDate: "2026-11-08", eventStartDate: "2027-02-23", eventEndDate: "2027-03-02",
  },
  {
    slug: "pakdd-2027", acronym: "PAKDD", name: "Pacific-Asia Conference on Knowledge Discovery and Data Mining", edition: 2027,
    websiteUrl: "https://pakdd.org", country: "TBA", researchAreas: ["Data Mining", "Machine Learning"],
    topics: ["Data mining", "Machine learning", "Graph mining", "Recommender systems", "Big data analytics"],
    paperTypes: ["FULL"], pageLimit: "12 pages (LNAI)", coreRank: "B", scopusIndexed: true, indexing: ["SCOPUS", "SPRINGER", "DBLP"], publisher: "Springer LNAI",
    submissionDeadline: `2026-11-15${AOE}`, notificationDate: "2027-01-31", eventStartDate: "2027-05-11", eventEndDate: "2027-05-14",
  },
];

const day = (value?: string) => (value ? new Date(`${value}T00:00:00.000Z`) : null);

export async function seedConferences(): Promise<{ created: number; skipped: number }> {
  const prisma = getPrisma();
  let created = 0;
  for (const c of CONFERENCES) {
    const existing = await prisma.conference.findUnique({ where: { slug: c.slug }, select: { id: true } });
    if (existing) continue;
    await prisma.conference.create({
      data: {
        slug: c.slug, acronym: c.acronym, name: c.name, edition: c.edition, websiteUrl: c.websiteUrl, cfpUrl: null,
        city: c.city ?? null, country: c.country ?? null, format: c.format ?? "IN_PERSON",
        researchAreas: c.researchAreas, topics: c.topics, paperTypes: c.paperTypes, pageLimit: c.pageLimit ?? null,
        coreRank: c.coreRank ?? null, rankSource: c.coreRank ? "CORE2023" : null, scopusIndexed: c.scopusIndexed,
        indexing: c.indexing, publisher: c.publisher ?? null,
        abstractDeadline: c.abstractDeadline ? new Date(c.abstractDeadline) : null,
        submissionDeadline: new Date(c.submissionDeadline),
        notificationDate: day(c.notificationDate), eventStartDate: day(c.eventStartDate), eventEndDate: day(c.eventEndDate),
        datesConfirmed: false, sourceNote: ESTIMATE_NOTE, status: "PUBLISHED",
      },
    });
    created += 1;
  }
  return { created, skipped: CONFERENCES.length - created };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  seedConferences()
    .then(({ created, skipped }) => console.log(`Conferences seeded: ${created} created, ${skipped} already present.`))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(disconnectPostgres);
}
