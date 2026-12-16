/**
 * Which trend topics each research area and interest of an academic profile stands for.
 * Reviewed as a document: docs/superpowers/specs/2026-12-16-personalized-trends-mapping.md (change both together).
 *
 * The profile stores plain names, and searching OpenAlex by name gives wrong topics ("Computer Vision" finds
 * musculoskeletal disorders), so the list is curated. It only decides what is listed: verdicts and forecasts are
 * always computed over the whole IT scope. A name that is not here is ignored, never guessed.
 */
export interface ProfileTopicRule {
  /** Names as offered at onboarding, then common abbreviations and Vietnamese names; compared without case. */
  names: readonly string[];
  /** Every scope topic of these subfields, except SUBFIELD_NOISE_TOPIC_IDS. */
  subfieldIds?: readonly string[];
  topicIds?: readonly string[];
  /** Covers most of the scope: used only when the other choices do not give enough topics. */
  broad?: boolean;
}

/** Research areas (required at onboarding). */
export const PROFILE_AREA_RULES: readonly ProfileTopicRule[] = [
  {
    names: ["Computer Science", "Information Technology", "Khoa học máy tính", "Công nghệ thông tin", "CNTT"],
    broad: true,
    subfieldIds: ["1702", "1703", "1704", "1705", "1706", "1707", "1708", "1709", "1710", "1711", "1712"], // Artificial Intelligence, Computational Theory and Mathematics, Computer Graphics and Computer-Aided Design, Computer Networks and Communications, Computer Science Applications, Computer Vision and Pattern Recognition, Hardware and Architecture, Human-Computer Interaction, Information Systems, Signal Processing, Software
  },
  {
    names: ["Software Engineering", "Kỹ thuật phần mềm", "Kỹ nghệ phần mềm", "Công nghệ phần mềm"],
    topicIds: [
      "T10260", // Software Engineering Research
      "T10430", // Software Engineering Techniques and Practices
      "T10639", // Advanced Software Engineering Methodologies
      "T10743", // Software Testing and Debugging Techniques
      "T12423", // Software Reliability and Analysis Research
      "T11450", // Model-Driven Software Engineering Techniques
      "T10126", // Logic, programming, and type systems
      "T10142", // Formal Methods in Verification
      "T11125", // Petri Nets in System Modeling
      "T12127", // Software System Performance and Reliability
      "T11675", // Open Source Software Innovations
      "T10679", // Service-Oriented Architecture and Web Services
      "T12799", // Mobile and Web Applications
      "T12601", // Web Applications and Data Management
      "T12479", // Web Application Security Vulnerabilities
      "T10533", // Teaching and Learning Programming
      "T10101", // Cloud Computing and Resource Management
      "T11424", // Security and Verification in Computing
      "T12000", // Systems Engineering Methodologies and Applications
    ],
  },
  {
    names: ["Artificial Intelligence", "AI", "Trí tuệ nhân tạo"],
    subfieldIds: ["1702"], // Artificial Intelligence
    topicIds: [
      "T10036", // Advanced Neural Network Applications
      "T10775", // Generative Adversarial Networks and Image Synthesis
      "T11714", // Multimodal Machine Learning Applications
      "T12549", // Image and Object Detection Techniques
      "T10812", // Human Pose and Action Recognition
      "T10653", // Robot Manipulation and Learning
      "T14414", // Artificial Intelligence in Education
      "T11396", // Artificial Intelligence in Healthcare
      "T12254", // Machine Learning in Bioinformatics
    ],
  },
  {
    names: ["Data Science", "Data Analysis", "Data Analytics", "Khoa học dữ liệu", "Phân tích dữ liệu"],
    topicIds: [
      "T10637", // Advanced Clustering Algorithms Research
      "T11512", // Anomaly Detection Techniques and Applications
      "T11901", // Bayesian Methods and Mixture Models
      "T11303", // Bayesian Modeling and Causal Inference
      "T12761", // Data Stream Mining Techniques
      "T12814", // Gaussian Processes and Bayesian Inference
      "T11652", // Imbalanced Data Classification Techniques
      "T12072", // Machine Learning and Algorithms
      "T12535", // Machine Learning and Data Classification
      "T12676", // Machine Learning and ELM
      "T10320", // Neural Networks and Applications
      "T11612", // Stochastic Gradient Optimization Techniques
      "T12026", // Explainable Artificial Intelligence (XAI)
      "T10764", // Privacy-Preserving Technologies in Data
      "T11273", // Advanced Graph Neural Networks
      "T11550", // Text and Document Classification Technologies
      "T10028", // Topic Modeling
      "T10664", // Sentiment Analysis and Opinion Mining
      "T10799", // Data Visualization and Analytics
      "T12536", // Topological and Geometric Data Analysis
      "T14351", // Statistical and Computational Modeling
      "T13748", // Advanced Statistical Modeling Techniques
      "T12205", // Time Series Analysis and Forecasting
      "T10317", // Advanced Database Systems and Queries
      "T11106", // Data Management and Algorithms
      "T11719", // Data Quality and Management
      "T10538", // Data Mining Algorithms and Applications
      "T13373", // Data Mining and Machine Learning Applications
      "T13647", // AI and Big Data Applications
      "T14280", // Big Data Technologies and Applications
      "T14347", // Big Data and Digital Economy
      "T10203", // Recommender Systems and Techniques
      "T12016", // Web Data Mining and Analysis
      "T14435", // Information Retrieval and Data Mining
      "T11986", // Scientific Computing and Data Management
      "T11181", // Advanced Data Storage Technologies
    ],
  },
  {
    names: ["Information Systems", "Hệ thống thông tin"],
    subfieldIds: ["1802"], // Information Systems and Management
    topicIds: [
      "T10317", // Advanced Database Systems and Queries
      "T11106", // Data Management and Algorithms
      "T11719", // Data Quality and Management
      "T10538", // Data Mining Algorithms and Applications
      "T13832", // Advanced Decision-Making Techniques
      "T14174", // Artificial Intelligence and Decision Support Systems
      "T14347", // Big Data and Digital Economy
      "T10270", // Blockchain Technology Applications and Security
      "T10101", // Cloud Computing and Resource Management
      "T10679", // Service-Oriented Architecture and Web Services
      "T12601", // Web Applications and Data Management
      "T12799", // Mobile and Web Applications
      "T12016", // Web Data Mining and Analysis
      "T13274", // Expert finding and Q&A systems
      "T14435", // Information Retrieval and Data Mining
      "T10286", // Information Retrieval and Search Behavior
      "T10203", // Recommender Systems and Techniques
      "T10215", // Semantic Web and Ontologies
      "T13514", // Experience-Based Knowledge Management
      "T13194", // ICT in Developing Communities
      "T10734", // Information and Cyber Security
      "T13874", // Information Architecture and Usability
      "T13034", // Information Systems Education and Curriculum Development
      "T14330", // Library Science and Information Systems
      "T11937", // Research Data Management Practices
      "T13976", // Web visibility and informetrics
      "T10803", // Innovative Human-Technology Interaction
      "T10470", // Usability and User Interface Design
    ],
  },
  {
    names: ["Cybersecurity", "Cyber Security", "Computer Security", "Information Security", "An toàn thông tin", "Bảo mật thông tin"],
    topicIds: [
      "T10734", // Information and Cyber Security
      "T13983", // Cybersecurity and Information Systems
      "T10400", // Network Security and Intrusion Detection
      "T11241", // Advanced Malware Detection Techniques
      "T11644", // Spam and Phishing Detection
      "T12479", // Web Application Security Vulnerabilities
      "T12034", // Digital and Cyber Forensics
      "T10237", // Cryptography and Data Security
      "T10927", // Access Control and Trust
      "T11504", // Advanced Authentication Protocols Security
      "T11800", // User Authentication and Security Systems
      "T10828", // Biometric Identification and Security
      "T10764", // Privacy-Preserving Technologies in Data
      "T11689", // Adversarial Robustness in Machine Learning
      "T11598", // Internet Traffic Analysis and Secure E-voting
      "T11498", // Security in Wireless Sensor Networks
      "T11614", // Cloud Data Security Solutions
      "T10270", // Blockchain Technology Applications and Security
      "T11693", // Cryptography and Residue Arithmetic
      "T13999", // Digital Rights Management and Security
      "T10388", // Advanced Steganography and Watermarking Techniques
      "T11017", // Chaos-based Image/Signal Encryption
      "T12357", // Digital Media Forensic Detection
      "T10951", // Cryptographic Implementations and Security
      "T12122", // Physical Unclonable Functions (PUFs) and Hardware Security
      "T11424", // Security and Verification in Computing
      "T10917", // Smart Grid Security and Resilience
      "T10020", // Quantum Information and Cryptography
      "T14042", // Technology and Security Systems
    ],
  },
  {
    names: ["Education", "Giáo dục"],
    topicIds: [
      "T14414", // Artificial Intelligence in Education
      "T12171", // Open Education and E-Learning
      "T11902", // Intelligent Tutoring Systems and Adaptive Learning
      "T11122", // Online Learning and Analytics
      "T11370", // Mobile Learning in Education
      "T10533", // Teaching and Learning Programming
      "T13567", // AI and Multimedia in Education
      "T13559", // Edcuational Technology Systems
      "T14246", // E-Learning and Knowledge Management
      "T14216", // Multimedia Learning Systems
      "T13873", // Educational Methods and Technology
      "T14025", // Educational Technology and Assessment
      "T14496", // Educational Technology and E-Learning
      "T13964", // Educational Technology and Optimization
      "T13482", // Engineering Education and Technology
      "T13034", // Information Systems Education and Curriculum Development
      "T13913", // Blockchain Technology in Education and Learning
      "T14103", // Educational Management and Quality
      "T13676", // Educational and Technological Research
      "T13836", // Educational Research and Pedagogy
      "T14455", // Technology and Education Systems
    ],
  },
  {
    names: ["Business and Management", "Business, Management and Accounting"],
    topicIds: [
      "T12028", // Knowledge Management and Sharing
      "T14222", // Knowledge Management and Technology
      "T10068", // Technology Adoption and User Behaviour
      "T14280", // Big Data Technologies and Applications
      "T14347", // Big Data and Digital Economy
      "T13832", // Advanced Decision-Making Techniques
      "T14174", // Artificial Intelligence and Decision Support Systems
      "T13647", // AI and Big Data Applications
      "T13514", // Experience-Based Knowledge Management
      "T14064", // Organizational and Employee Performance
      "T10270", // Blockchain Technology Applications and Security
      "T10203", // Recommender Systems and Techniques
      "T10664", // Sentiment Analysis and Opinion Mining
      "T10803", // Innovative Human-Technology Interaction
      "T11995", // FinTech, Crowdfunding, Digital Finance
      "T11326", // Stock Market Forecasting Methods
    ],
  },
  {
    names: ["Economics, Econometrics and Finance"],
    topicIds: [
      "T11995", // FinTech, Crowdfunding, Digital Finance
      "T11326", // Stock Market Forecasting Methods
      "T12205", // Time Series Analysis and Forecasting
      "T10270", // Blockchain Technology Applications and Security
      "T14347", // Big Data and Digital Economy
      "T11303", // Bayesian Modeling and Causal Inference
      "T13748", // Advanced Statistical Modeling Techniques
    ],
  },
  {
    names: ["Decision Sciences"],
    subfieldIds: ["1802"], // Information Systems and Management
    topicIds: [
      "T13832", // Advanced Decision-Making Techniques
      "T14174", // Artificial Intelligence and Decision Support Systems
      "T10848", // Advanced Multi-Objective Optimization Algorithms
      "T10545", // Optimization and Variational Analysis
      "T11975", // Evolutionary Algorithms and Applications
      "T10100", // Metaheuristic Optimization Algorithms Research
      "T12288", // Optimization and Search Problems
      "T11596", // Constraint Satisfaction and Optimization
      "T11303", // Bayesian Modeling and Causal Inference
      "T14175", // Intuitionistic Fuzzy Systems Applications
      "T10456", // Multi-Agent Systems and Negotiation
    ],
  },
  {
    names: ["Engineering"],
    subfieldIds: ["2207", "1711"], // Control and Systems Engineering, Signal Processing
    topicIds: [
      "T13420", // Arduino and IoT Applications
      "T12079", // IoT Networks and Protocols
      "T10761", // Vehicular Ad Hoc Networks (VANETs)
      "T13541", // IoT-based Control Systems
      "T10904", // Embedded Systems Design Techniques
      "T11032", // VLSI and Analog Circuit Testing
      "T10714", // Software-Defined Networks and 5G
      "T10575", // Wireless Communication Networks Research
      "T10191", // Robotics and Sensor-Based Localization
      "T10462", // Reinforcement Learning in Robotics
    ],
  },
  {
    names: ["Energy"],
    topicIds: [
      "T10223", // Microgrid Control and Optimization
      "T10917", // Smart Grid Security and Resilience
      "T10972", // Power Systems Fault Detection
      "T11053", // Process Optimization and Integration
      "T14098", // Energy Efficiency in Computing
      "T14250", // Energy and Environmental Systems
      "T10080", // Energy Efficient Wireless Sensor Networks
    ],
  },
  {
    names: ["Mathematics"],
    subfieldIds: ["1703", "2611", "2614"], // Computational Theory and Mathematics, Modeling and Simulation, Theoretical Computer Science
    topicIds: [
      "T12814", // Gaussian Processes and Bayesian Inference
      "T11901", // Bayesian Methods and Mixture Models
      "T11303", // Bayesian Modeling and Causal Inference
      "T11612", // Stochastic Gradient Optimization Techniques
      "T12772", // Control and Stability of Dynamical Systems
      "T11110", // Stability and Controllability of Differential Equations
    ],
  },
  {
    names: ["Medicine", "Nursing", "Dentistry", "Health Professions"],
    topicIds: [
      "T13702", // Machine Learning in Healthcare
      "T11396", // Artificial Intelligence in Healthcare
      "T10862", // AI in cancer detection
      "T10350", // Electronic Health Records Systems
      "T12422", // Radiomics and Machine Learning in Medical Imaging
      "T10052", // Medical Image Segmentation Techniques
      "T12702", // Brain Tumor Detection and Classification
      "T12874", // Digital Imaging for Blood Diseases
      "T11446", // Mobile Health and mHealth Applications
      "T14071", // Healthcare during COVID-19 Pandemic
      "T12943", // COVID-19 Digital Contact Tracing
      "T10410", // COVID-19 epidemiological studies
      "T11829", // Mathematical Biology Tumor Growth
      "T14381", // Psychiatry, Mental Health, Neuroscience
      "T11710", // Biomedical Text Mining and Ontologies
    ],
  },
  {
    names: ["Biochemistry, Genetics and Molecular Biology", "Immunology and Microbiology"],
    topicIds: [
      "T12254", // Machine Learning in Bioinformatics
      "T10887", // Bioinformatics and Genomic Networks
      "T11710", // Biomedical Text Mining and Ontologies
      "T10211", // Computational Drug Discovery Methods
      "T12029", // DNA and Biological Computing
      "T11829", // Mathematical Biology Tumor Growth
      "T10410", // COVID-19 epidemiological studies
    ],
  },
  {
    names: ["Pharmacology, Toxicology and Pharmaceutics"],
    topicIds: [
      "T10211", // Computational Drug Discovery Methods
      "T12254", // Machine Learning in Bioinformatics
      "T10887", // Bioinformatics and Genomic Networks
      "T11710", // Biomedical Text Mining and Ontologies
      "T12029", // DNA and Biological Computing
      "T11396", // Artificial Intelligence in Healthcare
    ],
  },
  {
    names: ["Neuroscience"],
    topicIds: [
      "T10429", // EEG and Brain-Computer Interfaces
      "T14381", // Psychiatry, Mental Health, Neuroscience
      "T13062", // Cognitive Computing and Networks
      "T12805", // Cognitive Science and Mapping
      "T12702", // Brain Tumor Detection and Classification
      "T12611", // Neural Networks and Reservoir Computing
      "T10667", // Emotion and Mood Recognition
      "T11605", // Visual Attention and Saliency Detection
    ],
  },
  {
    names: ["Psychology"],
    topicIds: [
      "T14381", // Psychiatry, Mental Health, Neuroscience
      "T10667", // Emotion and Mood Recognition
      "T13062", // Cognitive Computing and Networks
      "T12805", // Cognitive Science and Mapping
      "T10803", // Innovative Human-Technology Interaction
      "T12262", // Hate Speech and Cyberbullying Detection
      "T14074", // Persona Design and Applications
      "T10648", // Virtual Reality Applications and Impacts
      "T12607", // Personal Information Management and User Behavior
      "T10068", // Technology Adoption and User Behaviour
      "T10664", // Sentiment Analysis and Opinion Mining
    ],
  },
  {
    names: ["Social Sciences"],
    topicIds: [
      "T10883", // Ethics and Social Impacts of AI
      "T13851", // Law, AI, and Intellectual Property
      "T12262", // Hate Speech and Cyberbullying Detection
      "T10664", // Sentiment Analysis and Opinion Mining
      "T13194", // ICT in Developing Communities
      "T12607", // Personal Information Management and User Behavior
      "T10068", // Technology Adoption and User Behaviour
      "T11675", // Open Source Software Innovations
      "T13976", // Web visibility and informetrics
      "T11704", // Mobile Crowdsensing and Crowdsourcing
      "T13924", // Internet of Things and Social Network Interactions
    ],
  },
  {
    names: ["Arts and Humanities"],
    topicIds: [
      "T14254", // Digital Media and Visual Art
      "T14145", // Diverse Cultural Media Analysis
      "T11309", // Music and Audio Processing
      "T12797", // History of Computing Technologies
      "T12380", // Authorship Attribution and Profiling
      "T10601", // Handwritten Text Recognition Techniques
      "T14330", // Library Science and Information Systems
      "T13874", // Information Architecture and Usability
      "T10648", // Virtual Reality Applications and Impacts
      "T13851", // Law, AI, and Intellectual Property
    ],
  },
  {
    names: ["Physics and Astronomy"],
    topicIds: [
      "T10020", // Quantum Information and Cryptography
      "T13650", // Computational Physics and Python Applications
      "T12611", // Neural Networks and Reservoir Computing
      "T10638", // Optical measurement and interference techniques
      "T11408", // Advanced Optical Imaging Technologies
      "T13182", // Quantum-Dot Cellular Automata
    ],
  },
  {
    names: ["Environmental Science"],
    topicIds: [
      "T10689", // Remote-Sensing Image Classification
      "T12983", // Satellite Image Processing and Photogrammetry
      "T13282", // Automated Road and Building Extraction
      "T13018", // Seismology and Earthquake Studies
      "T14250", // Energy and Environmental Systems
      "T14387", // Environmental Engineering and Cultural Studies
    ],
  },
  {
    names: ["Agricultural and Biological Sciences"],
    topicIds: [
      "T10616", // Smart Agriculture and AI
      "T10689", // Remote-Sensing Image Classification
      "T12983", // Satellite Image Processing and Photogrammetry
    ],
  },
  {
    names: ["Earth and Planetary Sciences"],
    topicIds: [
      "T13018", // Seismology and Earthquake Studies
      "T10689", // Remote-Sensing Image Classification
      "T12983", // Satellite Image Processing and Photogrammetry
      "T13282", // Automated Road and Building Extraction
    ],
  },
];

/** Research interests (optional at onboarding). */
export const PROFILE_INTEREST_RULES: readonly ProfileTopicRule[] = [
  {
    names: ["Natural Language Processing", "NLP", "Xử lý ngôn ngữ tự nhiên"],
    topicIds: [
      "T10181", // Natural Language Processing Techniques
      "T10028", // Topic Modeling
      "T13083", // Advanced Text Analysis Techniques
      "T10664", // Sentiment Analysis and Opinion Mining
      "T11550", // Text and Document Classification Technologies
      "T12031", // Speech and dialogue systems
      "T12380", // Authorship Attribution and Profiling
      "T11710", // Biomedical Text Mining and Ontologies
    ],
  },
  {
    names: ["Computer Vision", "Thị giác máy tính"],
    subfieldIds: ["1707"], // Computer Vision and Pattern Recognition
  },
  {
    names: ["Human-computer Interaction", "Human Computer Interaction", "HCI", "Tương tác người máy", "Tương tác người - máy"],
    subfieldIds: ["1709"], // Human-Computer Interaction
    topicIds: [
      "T13874", // Information Architecture and Usability
      "T10444", // Context-Aware Activity Recognition Systems
      "T10667", // Emotion and Mood Recognition
      "T10888", // Augmented Reality Applications
      "T10429", // EEG and Brain-Computer Interfaces
    ],
  },
  {
    names: ["Information Retrieval", "Truy hồi thông tin", "Truy xuất thông tin"],
    topicIds: [
      "T10286", // Information Retrieval and Search Behavior
      "T14435", // Information Retrieval and Data Mining
      "T10203", // Recommender Systems and Techniques
      "T10215", // Semantic Web and Ontologies
      "T13274", // Expert finding and Q&A systems
      "T12016", // Web Data Mining and Analysis
      "T10627", // Advanced Image and Video Retrieval Techniques
      "T10824", // Image Retrieval and Classification Techniques
    ],
  },
  {
    names: ["Software Systems"],
    topicIds: [
      "T10743", // Software Testing and Debugging Techniques
      "T10639", // Advanced Software Engineering Methodologies
      "T11450", // Model-Driven Software Engineering Techniques
      "T10126", // Logic, programming, and type systems
      "T12423", // Software Reliability and Analysis Research
      "T12127", // Software System Performance and Reliability
      "T10679", // Service-Oriented Architecture and Web Services
      "T10772", // Distributed systems and fault tolerance
      "T10715", // Distributed and Parallel Computing Systems
      "T10101", // Cloud Computing and Resource Management
    ],
  },
  {
    names: ["LLM for Software Engineering"],
    topicIds: [
      "T10260", // Software Engineering Research
      "T10430", // Software Engineering Techniques and Practices
      "T10743", // Software Testing and Debugging Techniques
      "T10126", // Logic, programming, and type systems
      "T10181", // Natural Language Processing Techniques
      "T10533", // Teaching and Learning Programming
    ],
  },
  {
    names: ["Automated Testing", "Software Testing", "Kiểm thử phần mềm", "Kiểm thử tự động"],
    topicIds: [
      "T10743", // Software Testing and Debugging Techniques
      "T12423", // Software Reliability and Analysis Research
      "T10142", // Formal Methods in Verification
      "T10260", // Software Engineering Research
    ],
  },
  {
    names: ["Code Review"],
    topicIds: [
      "T10260", // Software Engineering Research
      "T10430", // Software Engineering Techniques and Practices
      "T11675", // Open Source Software Innovations
      "T12423", // Software Reliability and Analysis Research
    ],
  },
  {
    names: ["Responsible AI", "AI Ethics", "AI Safety", "Trustworthy AI", "Đạo đức AI"],
    topicIds: [
      "T10883", // Ethics and Social Impacts of AI
      "T12026", // Explainable Artificial Intelligence (XAI)
      "T11689", // Adversarial Robustness in Machine Learning
      "T10764", // Privacy-Preserving Technologies in Data
      "T13851", // Law, AI, and Intellectual Property
    ],
  },
  {
    names: ["Predictive Analytics"],
    topicIds: [
      "T12205", // Time Series Analysis and Forecasting
      "T12535", // Machine Learning and Data Classification
      "T12072", // Machine Learning and Algorithms
      "T11512", // Anomaly Detection Techniques and Applications
      "T13373", // Data Mining and Machine Learning Applications
      "T13647", // AI and Big Data Applications
      "T11122", // Online Learning and Analytics
    ],
  },
  {
    names: ["Data Visualization", "Trực quan hóa dữ liệu"],
    topicIds: [
      "T10799", // Data Visualization and Analytics
      "T10481", // Computer Graphics and Visualization Techniques
      "T12536", // Topological and Geometric Data Analysis
    ],
  },
  {
    names: ["Digital Transformation", "Chuyển đổi số"],
    topicIds: [
      "T10068", // Technology Adoption and User Behaviour
      "T14347", // Big Data and Digital Economy
      "T14280", // Big Data Technologies and Applications
      "T10803", // Innovative Human-Technology Interaction
      "T12028", // Knowledge Management and Sharing
      "T14222", // Knowledge Management and Technology
      "T13344", // Industrial Automation and Control Systems
    ],
  },
  {
    names: ["Privacy and Security"],
    topicIds: [
      "T10764", // Privacy-Preserving Technologies in Data
      "T10237", // Cryptography and Data Security
      "T10927", // Access Control and Trust
      "T11614", // Cloud Data Security Solutions
      "T11800", // User Authentication and Security Systems
      "T10734", // Information and Cyber Security
      "T10270", // Blockchain Technology Applications and Security
    ],
  },
  {
    names: ["Network Security", "An ninh mạng"],
    topicIds: [
      "T10400", // Network Security and Intrusion Detection
      "T11498", // Security in Wireless Sensor Networks
      "T11504", // Advanced Authentication Protocols Security
      "T11241", // Advanced Malware Detection Techniques
      "T11598", // Internet Traffic Analysis and Secure E-voting
      "T13983", // Cybersecurity and Information Systems
    ],
  },
  {
    names: ["Educational Technology", "EdTech", "E-Learning", "AI in Education", "Learning Analytics", "Công nghệ giáo dục"],
    topicIds: [
      "T14414", // Artificial Intelligence in Education
      "T12171", // Open Education and E-Learning
      "T11902", // Intelligent Tutoring Systems and Adaptive Learning
      "T11122", // Online Learning and Analytics
      "T11370", // Mobile Learning in Education
      "T13559", // Edcuational Technology Systems
      "T13567", // AI and Multimedia in Education
      "T14246", // E-Learning and Knowledge Management
      "T14216", // Multimedia Learning Systems
      "T13873", // Educational Methods and Technology
      "T14025", // Educational Technology and Assessment
      "T14496", // Educational Technology and E-Learning
      "T13964", // Educational Technology and Optimization
    ],
  },
  {
    names: ["Learning Assessment"],
    topicIds: [
      "T14025", // Educational Technology and Assessment
      "T11122", // Online Learning and Analytics
      "T11902", // Intelligent Tutoring Systems and Adaptive Learning
      "T14103", // Educational Management and Quality
    ],
  },
  {
    names: ["Inclusive Education"],
    topicIds: [
      "T11707", // Gaze Tracking and Assistive Technology
      "T12171", // Open Education and E-Learning
      "T13194", // ICT in Developing Communities
    ],
  },
  {
    names: ["Consumer Behavior"],
    topicIds: [
      "T10068", // Technology Adoption and User Behaviour
      "T10203", // Recommender Systems and Techniques
      "T10664", // Sentiment Analysis and Opinion Mining
    ],
  },
  {
    names: ["Human Behavior"],
    topicIds: [
      "T10444", // Context-Aware Activity Recognition Systems
      "T10667", // Emotion and Mood Recognition
      "T10803", // Innovative Human-Technology Interaction
      "T12607", // Personal Information Management and User Behavior
    ],
  },
  {
    names: ["Social Inequality"],
    topicIds: [
      "T13194", // ICT in Developing Communities
      "T10883", // Ethics and Social Impacts of AI
    ],
  },
  {
    names: ["Cultural Studies"],
    topicIds: [
      "T14145", // Diverse Cultural Media Analysis
    ],
  },
  {
    names: ["Digital Humanities"],
    topicIds: [
      "T14254", // Digital Media and Visual Art
      "T14145", // Diverse Cultural Media Analysis
      "T12380", // Authorship Attribution and Profiling
      "T10601", // Handwritten Text Recognition Techniques
      "T14330", // Library Science and Information Systems
    ],
  },
  {
    names: ["Public Health"],
    topicIds: [
      "T10410", // COVID-19 epidemiological studies
      "T14071", // Healthcare during COVID-19 Pandemic
      "T12943", // COVID-19 Digital Contact Tracing
      "T11446", // Mobile Health and mHealth Applications
      "T13702", // Machine Learning in Healthcare
    ],
  },
  {
    names: ["Clinical Outcomes"],
    topicIds: [
      "T13702", // Machine Learning in Healthcare
      "T11396", // Artificial Intelligence in Healthcare
      "T10350", // Electronic Health Records Systems
      "T12422", // Radiomics and Machine Learning in Medical Imaging
    ],
  },
  {
    names: ["Molecular Biology"],
    topicIds: [
      "T12254", // Machine Learning in Bioinformatics
      "T10887", // Bioinformatics and Genomic Networks
      "T10211", // Computational Drug Discovery Methods
      "T12029", // DNA and Biological Computing
    ],
  },
  {
    names: ["Computational Physics"],
    topicIds: [
      "T13650", // Computational Physics and Python Applications
      "T13286", // Modeling and Simulation Systems
      "T10792", // Matrix Theory and Algorithms
      "T11697", // Numerical Methods and Algorithms
    ],
  },
  {
    names: ["Renewable Energy"],
    topicIds: [
      "T10223", // Microgrid Control and Optimization
      "T10917", // Smart Grid Security and Resilience
    ],
  },
  {
    names: ["Engineering Optimization"],
    topicIds: [
      "T10848", // Advanced Multi-Objective Optimization Algorithms
      "T10100", // Metaheuristic Optimization Algorithms Research
      "T11975", // Evolutionary Algorithms and Applications
      "T10791", // Advanced Control Systems Optimization
      "T11053", // Process Optimization and Integration
    ],
  },
  {
    names: ["Applied Mathematics"],
    topicIds: [
      "T13806", // Mathematical and Computational Methods
      "T10288", // Fractional Differential Equations Solutions
      "T11697", // Numerical Methods and Algorithms
      "T10792", // Matrix Theory and Algorithms
      "T12772", // Control and Stability of Dynamical Systems
    ],
  },
  {
    names: ["Mathematical Optimization", "Optimization", "Tối ưu hóa"],
    topicIds: [
      "T10545", // Optimization and Variational Analysis
      "T10848", // Advanced Multi-Objective Optimization Algorithms
      "T10100", // Metaheuristic Optimization Algorithms Research
      "T11975", // Evolutionary Algorithms and Applications
      "T12288", // Optimization and Search Problems
      "T11612", // Stochastic Gradient Optimization Techniques
    ],
  },
];

/** Common IT fields that are typed freely on the profile page, not offered at onboarding. */
export const PROFILE_COMMON_RULES: readonly ProfileTopicRule[] = [
  {
    names: ["Machine Learning", "ML", "Học máy"],
    topicIds: [
      "T12072", // Machine Learning and Algorithms
      "T12535", // Machine Learning and Data Classification
      "T12676", // Machine Learning and ELM
      "T10320", // Neural Networks and Applications
      "T10036", // Advanced Neural Network Applications
      "T10462", // Reinforcement Learning in Robotics
      "T11307", // Domain Adaptation and Few-Shot Learning
      "T11612", // Stochastic Gradient Optimization Techniques
      "T11273", // Advanced Graph Neural Networks
      "T11303", // Bayesian Modeling and Causal Inference
      "T11901", // Bayesian Methods and Mixture Models
      "T12814", // Gaussian Processes and Bayesian Inference
      "T10637", // Advanced Clustering Algorithms Research
      "T11512", // Anomaly Detection Techniques and Applications
      "T11652", // Imbalanced Data Classification Techniques
      "T12761", // Data Stream Mining Techniques
      "T12026", // Explainable Artificial Intelligence (XAI)
      "T11689", // Adversarial Robustness in Machine Learning
      "T10764", // Privacy-Preserving Technologies in Data
      "T10775", // Generative Adversarial Networks and Image Synthesis
      "T11714", // Multimodal Machine Learning Applications
      "T12205", // Time Series Analysis and Forecasting
    ],
  },
  {
    names: ["Deep Learning", "Neural Networks", "Học sâu"],
    topicIds: [
      "T10036", // Advanced Neural Network Applications
      "T10320", // Neural Networks and Applications
      "T10775", // Generative Adversarial Networks and Image Synthesis
      "T11714", // Multimodal Machine Learning Applications
      "T11273", // Advanced Graph Neural Networks
      "T11307", // Domain Adaptation and Few-Shot Learning
      "T11612", // Stochastic Gradient Optimization Techniques
      "T11689", // Adversarial Robustness in Machine Learning
      "T12026", // Explainable Artificial Intelligence (XAI)
      "T10462", // Reinforcement Learning in Robotics
      "T10181", // Natural Language Processing Techniques
      "T10201", // Speech Recognition and Synthesis
    ],
  },
  {
    names: ["Reinforcement Learning", "Học tăng cường"],
    topicIds: [
      "T10462", // Reinforcement Learning in Robotics
      "T12794", // Adaptive Dynamic Programming Control
      "T10653", // Robot Manipulation and Learning
      "T10456", // Multi-Agent Systems and Negotiation
      "T11574", // Artificial Intelligence in Games
    ],
  },
  {
    names: ["Generative AI", "Large Language Models", "LLM", "LLMs", "AI tạo sinh", "Mô hình ngôn ngữ lớn"],
    topicIds: [
      "T10181", // Natural Language Processing Techniques
      "T10028", // Topic Modeling
      "T11714", // Multimodal Machine Learning Applications
      "T10775", // Generative Adversarial Networks and Image Synthesis
      "T12031", // Speech and dialogue systems
      "T10883", // Ethics and Social Impacts of AI
      "T13851", // Law, AI, and Intellectual Property
    ],
  },
  {
    names: ["Knowledge Graphs", "Knowledge Graph", "Semantic Web", "Ontologies", "Đồ thị tri thức"],
    topicIds: [
      "T10215", // Semantic Web and Ontologies
      "T11273", // Advanced Graph Neural Networks
      "T11010", // Logic, Reasoning, and Knowledge
      "T11710", // Biomedical Text Mining and Ontologies
      "T11719", // Data Quality and Management
      "T13274", // Expert finding and Q&A systems
    ],
  },
  {
    names: ["Retrieval-Augmented Generation", "RAG"],
    topicIds: [
      "T10181", // Natural Language Processing Techniques
      "T10028", // Topic Modeling
      "T10286", // Information Retrieval and Search Behavior
      "T14435", // Information Retrieval and Data Mining
      "T13274", // Expert finding and Q&A systems
      "T10215", // Semantic Web and Ontologies
    ],
  },
  {
    names: ["Data Mining", "Khai phá dữ liệu"],
    topicIds: [
      "T10538", // Data Mining Algorithms and Applications
      "T13373", // Data Mining and Machine Learning Applications
      "T12761", // Data Stream Mining Techniques
      "T12016", // Web Data Mining and Analysis
      "T14435", // Information Retrieval and Data Mining
      "T10637", // Advanced Clustering Algorithms Research
      "T11512", // Anomaly Detection Techniques and Applications
      "T11652", // Imbalanced Data Classification Techniques
      "T11063", // Rough Sets and Fuzzy Logic
    ],
  },
  {
    names: ["Big Data", "Data Engineering", "Dữ liệu lớn"],
    topicIds: [
      "T14280", // Big Data Technologies and Applications
      "T13647", // AI and Big Data Applications
      "T14347", // Big Data and Digital Economy
      "T12761", // Data Stream Mining Techniques
      "T11719", // Data Quality and Management
      "T10317", // Advanced Database Systems and Queries
      "T11106", // Data Management and Algorithms
      "T11181", // Advanced Data Storage Technologies
      "T10715", // Distributed and Parallel Computing Systems
      "T10101", // Cloud Computing and Resource Management
    ],
  },
  {
    names: ["Databases", "Database Systems", "Cơ sở dữ liệu"],
    topicIds: [
      "T10317", // Advanced Database Systems and Queries
      "T11106", // Data Management and Algorithms
      "T11719", // Data Quality and Management
      "T12601", // Web Applications and Data Management
      "T11181", // Advanced Data Storage Technologies
    ],
  },
  {
    names: ["Recommender Systems", "Recommendation Systems", "Hệ thống gợi ý", "Hệ gợi ý"],
    topicIds: [
      "T10203", // Recommender Systems and Techniques
      "T12016", // Web Data Mining and Analysis
      "T10286", // Information Retrieval and Search Behavior
      "T14435", // Information Retrieval and Data Mining
      "T12607", // Personal Information Management and User Behavior
    ],
  },
  {
    names: ["Web Systems", "Web Development", "Web Technologies", "Web Engineering", "Phát triển web"],
    topicIds: [
      "T12601", // Web Applications and Data Management
      "T12799", // Mobile and Web Applications
      "T10679", // Service-Oriented Architecture and Web Services
      "T12479", // Web Application Security Vulnerabilities
      "T12016", // Web Data Mining and Analysis
      "T10215", // Semantic Web and Ontologies
      "T11478", // Caching and Content Delivery
      "T13976", // Web visibility and informetrics
    ],
  },
  {
    names: ["Mobile Computing", "Mobile Development", "Mobile Applications", "Phát triển ứng dụng di động"],
    topicIds: [
      "T12799", // Mobile and Web Applications
      "T11446", // Mobile Health and mHealth Applications
      "T11370", // Mobile Learning in Education
      "T11704", // Mobile Crowdsensing and Crowdsourcing
      "T10444", // Context-Aware Activity Recognition Systems
      "T10246", // Mobile Ad Hoc Networks
    ],
  },
  {
    names: ["Cloud Computing", "Điện toán đám mây"],
    topicIds: [
      "T10101", // Cloud Computing and Resource Management
      "T11614", // Cloud Data Security Solutions
      "T14067", // Cloud Computing and Remote Desktop Technologies
      "T10273", // IoT and Edge/Fog Computing
      "T10679", // Service-Oriented Architecture and Web Services
      "T10715", // Distributed and Parallel Computing Systems
      "T14098", // Energy Efficiency in Computing
    ],
  },
  {
    names: ["Distributed Systems", "Parallel Computing", "High Performance Computing", "Hệ thống phân tán"],
    topicIds: [
      "T10772", // Distributed systems and fault tolerance
      "T10715", // Distributed and Parallel Computing Systems
      "T10054", // Parallel Computing and Optimization Techniques
      "T10742", // Peer-to-Peer Network Technologies
      "T10829", // Interconnection Networks and Systems
      "T10101", // Cloud Computing and Resource Management
      "T10273", // IoT and Edge/Fog Computing
    ],
  },
  {
    names: ["Internet of Things", "IoT", "Internet vạn vật"],
    topicIds: [
      "T10273", // IoT and Edge/Fog Computing
      "T12079", // IoT Networks and Protocols
      "T13535", // Wireless Sensor Networks and IoT
      "T13038", // Internet of Things and AI
      "T13541", // IoT-based Control Systems
      "T13420", // Arduino and IoT Applications
      "T13924", // Internet of Things and Social Network Interactions
      "T10080", // Energy Efficient Wireless Sensor Networks
      "T11498", // Security in Wireless Sensor Networks
      "T10986", // RFID technology advancements
    ],
  },
  {
    names: ["Computer Networks", "Networking", "Mạng máy tính"],
    topicIds: [
      "T10138", // Network Traffic and Congestion Control
      "T10714", // Software-Defined Networks and 5G
      "T11158", // Wireless Networks and Protocols
      "T10575", // Wireless Communication Networks Research
      "T12326", // Network Packet Processing and Optimization
      "T10246", // Mobile Ad Hoc Networks
      "T10080", // Energy Efficient Wireless Sensor Networks
      "T10829", // Interconnection Networks and Systems
      "T10742", // Peer-to-Peer Network Technologies
      "T11478", // Caching and Content Delivery
      "T11896", // Opportunistic and Delay-Tolerant Networks
      "T10400", // Network Security and Intrusion Detection
      "T10761", // Vehicular Ad Hoc Networks (VANETs)
      "T12079", // IoT Networks and Protocols
    ],
  },
  {
    names: ["Blockchain", "Chuỗi khối"],
    topicIds: [
      "T10270", // Blockchain Technology Applications and Security
      "T13913", // Blockchain Technology in Education and Learning
      "T10237", // Cryptography and Data Security
      "T11995", // FinTech, Crowdfunding, Digital Finance
      "T10772", // Distributed systems and fault tolerance
    ],
  },
  {
    names: ["Cryptography", "Mật mã học"],
    topicIds: [
      "T10237", // Cryptography and Data Security
      "T11693", // Cryptography and Residue Arithmetic
      "T10951", // Cryptographic Implementations and Security
      "T10020", // Quantum Information and Cryptography
      "T11017", // Chaos-based Image/Signal Encryption
      "T11504", // Advanced Authentication Protocols Security
      "T12122", // Physical Unclonable Functions (PUFs) and Hardware Security
    ],
  },
  {
    names: ["Robotics", "Robotics and Automation", "Người máy"],
    topicIds: [
      "T10586", // Robotic Path Planning Algorithms
      "T10653", // Robot Manipulation and Learning
      "T10879", // Robotic Locomotion and Control
      "T10571", // Robotic Mechanisms and Dynamics
      "T11615", // Control and Dynamics of Mobile Robots
      "T10191", // Robotics and Sensor-Based Localization
      "T10462", // Reinforcement Learning in Robotics
      "T13382", // Robotics and Automated Systems
      "T10249", // Distributed Control Multi-Agent Systems
    ],
  },
  {
    names: ["Embedded Systems", "Hệ thống nhúng"],
    topicIds: [
      "T10904", // Embedded Systems Design Techniques
      "T12941", // Embedded Systems and FPGA Design
      "T10933", // Real-Time Systems Scheduling
      "T12810", // Real-time simulation and control systems
      "T13420", // Arduino and IoT Applications
      "T11032", // VLSI and Analog Circuit Testing
    ],
  },
  {
    names: ["Image Processing", "Xử lý ảnh"],
    topicIds: [
      "T12923", // Digital Image Processing Techniques
      "T11105", // Advanced Image Processing Techniques
      "T11019", // Image Enhancement Techniques
      "T10688", // Image and Signal Denoising Methods
      "T13114", // Image Processing Techniques and Applications
      "T14339", // Image Processing and 3D Reconstruction
      "T11165", // Image and Video Quality Assessment
      "T11659", // Advanced Image Fusion Techniques
      "T10052", // Medical Image Segmentation Techniques
      "T12549", // Image and Object Detection Techniques
    ],
  },
  {
    names: ["Medical Imaging", "Medical Image Analysis"],
    topicIds: [
      "T10052", // Medical Image Segmentation Techniques
      "T12422", // Radiomics and Machine Learning in Medical Imaging
      "T10862", // AI in cancer detection
      "T12702", // Brain Tumor Detection and Classification
      "T12874", // Digital Imaging for Blood Diseases
    ],
  },
  {
    names: ["AI in Healthcare", "Healthcare AI", "Health Informatics", "Biomedical AI", "Tin học y tế"],
    topicIds: [
      "T11396", // Artificial Intelligence in Healthcare
      "T13702", // Machine Learning in Healthcare
      "T10862", // AI in cancer detection
      "T12422", // Radiomics and Machine Learning in Medical Imaging
      "T10052", // Medical Image Segmentation Techniques
      "T12702", // Brain Tumor Detection and Classification
      "T10350", // Electronic Health Records Systems
      "T11710", // Biomedical Text Mining and Ontologies
      "T11446", // Mobile Health and mHealth Applications
    ],
  },
  {
    names: ["Bioinformatics", "Tin sinh học"],
    topicIds: [
      "T10887", // Bioinformatics and Genomic Networks
      "T12254", // Machine Learning in Bioinformatics
      "T10211", // Computational Drug Discovery Methods
      "T12029", // DNA and Biological Computing
      "T11710", // Biomedical Text Mining and Ontologies
    ],
  },
  {
    names: ["Speech Processing", "Speech Recognition", "Xử lý tiếng nói"],
    topicIds: [
      "T10201", // Speech Recognition and Synthesis
      "T10860", // Speech and Audio Processing
      "T12031", // Speech and dialogue systems
      "T11309", // Music and Audio Processing
      "T11447", // Blind Source Separation Techniques
    ],
  },
  {
    names: ["Augmented Reality", "Virtual Reality", "AR/VR", "Extended Reality", "Thực tế ảo"],
    topicIds: [
      "T10888", // Augmented Reality Applications
      "T10648", // Virtual Reality Applications and Impacts
      "T10789", // Interactive and Immersive Displays
      "T10481", // Computer Graphics and Visualization Techniques
      "T12290", // Human Motion and Animation
    ],
  },
  {
    names: ["Algorithms", "Data Structures and Algorithms", "Theoretical Computer Science", "Thuật toán"],
    topicIds: [
      "T10720", // Complexity and Algorithms in Graphs
      "T12292", // Graph Theory and Algorithms
      "T11269", // Algorithms and Data Compression
      "T12288", // Optimization and Search Problems
      "T11567", // semigroups and automata theory
      "T12002", // Computability, Logic, AI Algorithms
      "T10996", // Computational Geometry and Mesh Generation
    ],
  },
  {
    names: ["DevOps"],
    topicIds: [
      "T12127", // Software System Performance and Reliability
      "T10101", // Cloud Computing and Resource Management
      "T10430", // Software Engineering Techniques and Practices
      "T10743", // Software Testing and Debugging Techniques
      "T10679", // Service-Oriented Architecture and Web Services
    ],
  },
  {
    names: ["FinTech", "Công nghệ tài chính"],
    topicIds: [
      "T11995", // FinTech, Crowdfunding, Digital Finance
      "T10270", // Blockchain Technology Applications and Security
      "T11326", // Stock Market Forecasting Methods
      "T14347", // Big Data and Digital Economy
      "T10068", // Technology Adoption and User Behaviour
    ],
  },
];

/** Too generic, or filed under the wrong subfield by OpenAlex: not added when a whole subfield is taken. */
export const SUBFIELD_NOISE_TOPIC_IDS: ReadonlySet<string> = new Set([
  "T14413", // Advanced Technologies in Various Fields
  "T13898", // Diverse Interdisciplinary Research Studies
  "T13674", // Computer Science and Engineering
  "T13018", // Seismology and Earthquake Studies
  "T13935", // Mathematical Control Systems and Analysis
  "T14064", // Organizational and Employee Performance
  "T13836", // Educational Research and Pedagogy
  "T14250", // Energy and Environmental Systems
  "T13345", // Advanced Technologies and Applied Computing
  "T14455", // Technology and Education Systems
  "T14155", // Advanced Technology in Applications
  "T14431", // Diverse Research and Applications
  "T13676", // Educational and Technological Research
  "T14387", // Environmental Engineering and Cultural Studies
  "T14484", // Technology and Data Analysis
  "T14042", // Technology and Security Systems
  "T13681", // Engineering and Information Technology
  "T14211", // Diverse academic research themes
  "T14470", // Advanced Data Processing Techniques
  "T14420", // Advanced Research in Systems and Signal Processing
  "T13771", // Advanced Research in Science and Engineering
  "T13717", // Advanced Algorithms and Applications
  "T14100", // Scientific Research and Technology
  "T13267", // Advanced Theoretical and Applied Studies in Material Sciences and Geometry
]);
