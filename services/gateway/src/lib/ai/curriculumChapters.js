/**
 * Class- and Board-specific Curriculum Chapter Catalog
 * Supports: CBSE, NEET, JEE, State Board (Karnataka PUC / SSLC), ICSE / ISC
 * Classes: 6th, 7th, 8th, 9th, 10th, 11th (incl. 11th Science/Commerce/Arts & 1st PUC),
 *          12th (incl. 12th Science/Commerce/Arts & 2nd PUC)
 */

export function normalizeClassLevel(raw = '10th') {
  const s = String(raw || '').toLowerCase().trim();
  if (/\b(12|12th|xii|2nd\s*puc|puc\s*ii|puc\s*2|ii\s*puc)\b/.test(s)) return '12th';
  if (/\b(11|11th|xi|1st\s*puc|puc\s*i|puc\s*1|i\s*puc)\b/.test(s)) return '11th';
  if (/\b(10|10th|sslc|x)\b/.test(s)) return '10th';
  if (/\b(9|9th|ix)\b/.test(s)) return '9th';
  if (/\b(8|8th|viii)\b/.test(s)) return '8th';
  if (/\b(7|7th|vii)\b/.test(s)) return '7th';
  if (/\b(6|6th|vi)\b/.test(s)) return '6th';
  return '10th';
}

export function normalizeBoard(raw = 'CBSE') {
  const s = String(raw || '').toLowerCase().trim();
  if (s.includes('neet')) return 'NEET';
  if (s.includes('jee')) return 'JEE';
  if (s.includes('icse') || s.includes('isc') || s.includes('cisce')) return 'ICSE';
  if (s.includes('state') || s.includes('puc') || s.includes('karnataka') || s.includes('sslc')) return 'State Board';
  return 'CBSE';
}

// Base NCERT / CBSE curriculum chapters by normalized grade & subject
const BASE_CBSE_CHAPTERS = {
  '12th': {
    'Physics': [
      'Electric Charges and Fields',
      'Electrostatic Potential and Capacitance',
      'Current Electricity',
      'Moving Charges and Magnetism',
      'Magnetism and Matter',
      'Electromagnetic Induction',
      'Alternating Current',
      'Electromagnetic Waves',
      'Ray Optics and Optical Instruments',
      'Wave Optics',
      'Dual Nature of Radiation and Matter',
      'Atoms',
      'Nuclei',
      'Semiconductor Electronics: Materials, Devices and Simple Circuits'
    ],
    'Chemistry': [
      'Solutions',
      'Electrochemistry',
      'Chemical Kinetics',
      'The d- and f-Block Elements',
      'Coordination Compounds',
      'Haloalkanes and Haloarenes',
      'Alcohols, Phenols and Ethers',
      'Aldehydes, Ketones and Carboxylic Acids',
      'Amines',
      'Biomolecules'
    ],
    'Biology': [
      'Sexual Reproduction in Flowering Plants',
      'Human Reproduction',
      'Reproductive Health',
      'Principles of Inheritance and Variation',
      'Molecular Basis of Inheritance',
      'Evolution',
      'Human Health and Disease',
      'Microbes in Human Welfare',
      'Biotechnology: Principles and Processes',
      'Biotechnology and its Applications',
      'Organisms and Populations',
      'Ecosystem',
      'Biodiversity and Conservation'
    ],
    'Mathematics': [
      'Relations and Functions',
      'Inverse Trigonometric Functions',
      'Matrices',
      'Determinants',
      'Continuity and Differentiability',
      'Applications of Derivatives',
      'Integrals',
      'Applications of Integrals',
      'Differential Equations',
      'Vector Algebra',
      'Three Dimensional Geometry',
      'Linear Programming',
      'Probability'
    ],
    'Science': [
      'Electrostatics and Current Electricity',
      'Magnetism, EMI and Optics',
      'Solutions, Electrochemistry and Chemical Kinetics',
      'Organic Chemistry and Biomolecules',
      'Genetics, Biotechnology and Ecology'
    ],
    'English': [
      'The Last Lesson & Lost Spring',
      'Deep Water & The Rattrap',
      'Indigo & Poets and Pancakes',
      'The Interview & Going Places',
      'My Mother at Sixty-Six & Keeping Quiet',
      'A Thing of Beauty & Aunt Jennifer’s Tigers',
      'Reading Comprehension & Notice/Invitation Writing',
      'Formal Letters, Article & Report Writing'
    ],
    'Social Science': [
      'Bricks, Beads and Bones (Harappan Civilisation)',
      'Kings, Farmers and Towns',
      'Bhakti-Sufi Traditions',
      'Mahatma Gandhi and the Nationalist Movement',
      'Challenges of Nation Building',
      'Era of One-Party Dominance & Politics of Planned Development',
      'Contemporary South Asia & International Organisations',
      'Human Geography: Nature and Scope',
      'National Income Accounting & Money and Banking'
    ]
  },
  '11th': {
    'Physics': [
      'Units and Measurements',
      'Motion in a Straight Line',
      'Motion in a Plane',
      'Laws of Motion',
      'Work, Energy and Power',
      'System of Particles and Rotational Motion',
      'Gravitation',
      'Mechanical Properties of Solids',
      'Mechanical Properties of Fluids',
      'Thermal Properties of Matter',
      'Thermodynamics',
      'Kinetic Theory of Gases',
      'Oscillations',
      'Waves'
    ],
    'Chemistry': [
      'Some Basic Concepts of Chemistry',
      'Structure of Atom',
      'Classification of Elements and Periodicity in Properties',
      'Chemical Bonding and Molecular Structure',
      'Chemical Thermodynamics',
      'Equilibrium',
      'Redox Reactions',
      'Organic Chemistry: Some Basic Principles and Techniques',
      'Hydrocarbons'
    ],
    'Biology': [
      'The Living World',
      'Biological Classification',
      'Plant Kingdom',
      'Animal Kingdom',
      'Morphology of Flowering Plants',
      'Anatomy of Flowering Plants',
      'Structural Organisation in Animals',
      'Cell: The Unit of Life',
      'Biomolecules',
      'Cell Cycle and Cell Division',
      'Photosynthesis in Higher Plants',
      'Respiration in Plants',
      'Plant Growth and Development',
      'Breathing and Exchange of Gases',
      'Body Fluids and Circulation',
      'Excretory Products and their Elimination',
      'Locomotion and Movement',
      'Neural Control and Coordination',
      'Chemical Coordination and Integration'
    ],
    'Mathematics': [
      'Sets',
      'Relations and Functions',
      'Trigonometric Functions',
      'Complex Numbers and Quadratic Equations',
      'Linear Inequalities',
      'Permutations and Combinations',
      'Binomial Theorem',
      'Sequences and Series',
      'Straight Lines',
      'Conic Sections',
      'Introduction to Three Dimensional Geometry',
      'Limits and Derivatives',
      'Statistics',
      'Probability'
    ],
    'Science': [
      'Kinematics and Laws of Motion',
      'Work, Energy, Gravitation and Thermodynamics',
      'Atomic Structure and Chemical Bonding',
      'Organic Chemistry Fundamentals and Hydrocarbons',
      'Cell Biology, Plant and Human Physiology'
    ],
    'English': [
      'The Portrait of a Lady & We’re Not Afraid to Die',
      'Discovering Tut & The Adventure',
      'Silk Road & The Voice of the Rain',
      'A Photograph & Childhood',
      'The Summer of the Beautiful White Horse & The Address',
      'Note-Making, Summarising & Speech/Debate Writing',
      'Grammar: Tenses, Clauses & Sentence Reordering'
    ],
    'Social Science': [
      'Writing and City Life (Mesopotamia)',
      'An Empire Across Three Continents',
      'Changing Cultural Traditions',
      'Constitution: Why and How & Rights in the Indian Constitution',
      'Election and Representation & Legislature/Executive',
      'Geography as a Discipline & Interior of the Earth',
      'Indian Economy on the Eve of Independence'
    ]
  },
  '10th': {
    'Physics': [
      'Light – Reflection and Refraction',
      'The Human Eye and the Colourful World',
      'Electricity',
      'Magnetic Effects of Electric Current'
    ],
    'Chemistry': [
      'Chemical Reactions and Equations',
      'Acids, Bases and Salts',
      'Metals and Non-metals',
      'Carbon and its Compounds'
    ],
    'Biology': [
      'Life Processes',
      'Control and Coordination',
      'How do Organisms Reproduce?',
      'Heredity',
      'Our Environment'
    ],
    'Mathematics': [
      'Real Numbers',
      'Polynomials',
      'Pair of Linear Equations in Two Variables',
      'Quadratic Equations',
      'Arithmetic Progressions',
      'Triangles',
      'Coordinate Geometry',
      'Introduction to Trigonometry',
      'Some Applications of Trigonometry',
      'Circles',
      'Areas Related to Circles',
      'Surface Areas and Volumes',
      'Statistics',
      'Probability'
    ],
    'Science': [
      'Chemical Reactions and Equations',
      'Acids, Bases and Salts',
      'Metals and Non-metals',
      'Carbon and its Compounds',
      'Life Processes',
      'Control and Coordination',
      'How do Organisms Reproduce?',
      'Heredity',
      'Light – Reflection and Refraction',
      'The Human Eye and the Colourful World',
      'Electricity',
      'Magnetic Effects of Electric Current',
      'Our Environment'
    ],
    'Social Science': [
      'The Rise of Nationalism in Europe',
      'Nationalism in India',
      'The Making of a Global World',
      'Print Culture and the Modern World',
      'Resources and Development',
      'Forest and Wildlife Resources',
      'Water Resources',
      'Agriculture',
      'Minerals and Energy Resources',
      'Manufacturing Industries',
      'Power Sharing',
      'Federalism',
      'Gender, Religion and Caste',
      'Political Parties',
      'Outcomes of Democracy',
      'Development',
      'Sectors of the Indian Economy',
      'Money and Credit',
      'Globalisation and the Indian Economy'
    ],
    'English': [
      'A Letter to God & Nelson Mandela',
      'Two Stories About Flying & From the Diary of Anne Frank',
      'Glimpses of India & Madam Rides the Bus',
      'The Sermon at Benares & The Proposal',
      'Dust of Snow, Fire and Ice & A Tiger in the Zoo',
      'Formal Letter Writing & Analytical Paragraph',
      'Tenses, Modals, Determiners & Reported Speech'
    ]
  },
  '9th': {
    'Physics': [
      'Motion',
      'Force and Laws of Motion',
      'Gravitation',
      'Work and Energy',
      'Sound'
    ],
    'Chemistry': [
      'Matter in Our Surroundings',
      'Is Matter Around Us Pure?',
      'Atoms and Molecules',
      'Structure of the Atom'
    ],
    'Biology': [
      'The Fundamental Unit of Life',
      'Tissues',
      'Improvement in Food Resources'
    ],
    'Mathematics': [
      'Number Systems',
      'Polynomials',
      'Coordinate Geometry',
      'Linear Equations in Two Variables',
      'Introduction to Euclid’s Geometry',
      'Lines and Angles',
      'Triangles',
      'Quadrilaterals',
      'Circles',
      'Heron’s Formula',
      'Surface Areas and Volumes',
      'Statistics'
    ],
    'Science': [
      'Matter in Our Surroundings',
      'Is Matter Around Us Pure?',
      'Atoms and Molecules',
      'Structure of the Atom',
      'The Fundamental Unit of Life',
      'Tissues',
      'Motion',
      'Force and Laws of Motion',
      'Gravitation',
      'Work and Energy',
      'Sound',
      'Improvement in Food Resources'
    ],
    'Social Science': [
      'The French Revolution',
      'Socialism in Europe and the Russian Revolution',
      'Nazism and the Rise of Hitler',
      'India – Size and Location',
      'Physical Features of India',
      'Drainage & Climate',
      'What is Democracy? Why Democracy?',
      'Constitutional Design & Electoral Politics',
      'The Story of Village Palampur & People as Resource',
      'Poverty as a Challenge & Food Security in India'
    ],
    'English': [
      'The Fun They Had & The Sound of Music',
      'The Little Girl & A Truly Beautiful Mind',
      'My Childhood & Reach for the Top',
      'The Road Not Taken & Wind',
      'Descriptive Paragraph & Diary Entry',
      'Grammar: Tenses, Subject-Verb Concord & Modals'
    ]
  },
  '8th': {
    'Physics': [
      'Force and Pressure',
      'Friction',
      'Sound',
      'Chemical Effects of Electric Current',
      'Some Natural Phenomena',
      'Light'
    ],
    'Chemistry': [
      'Coal and Petroleum',
      'Combustion and Flame',
      'Materials: Metals and Non-Metals'
    ],
    'Biology': [
      'Crop Production and Management',
      'Microorganisms: Friend and Foe',
      'Conservation of Plants and Animals',
      'Reproduction in Animals',
      'Reaching the Age of Adolescence'
    ],
    'Mathematics': [
      'Rational Numbers',
      'Linear Equations in One Variable',
      'Understanding Quadrilaterals',
      'Data Handling',
      'Squares and Square Roots',
      'Cubes and Cube Roots',
      'Comparing Quantities',
      'Algebraic Expressions and Identities',
      'Mensuration',
      'Exponents and Powers',
      'Direct and Inverse Proportions',
      'Factorisation',
      'Introduction to Graphs'
    ],
    'Science': [
      'Crop Production and Management',
      'Microorganisms: Friend and Foe',
      'Coal and Petroleum',
      'Combustion and Flame',
      'Conservation of Plants and Animals',
      'Reproduction in Animals',
      'Reaching the Age of Adolescence',
      'Force and Pressure',
      'Friction',
      'Sound',
      'Chemical Effects of Electric Current',
      'Some Natural Phenomena',
      'Light'
    ],
    'Social Science': [
      'How, When and Where & From Trade to Territory',
      'Ruling the Countryside & When People Rebel 1857',
      'The Making of the National Movement',
      'Resources & Land, Soil, Water, Natural Vegetation',
      'Agriculture & Industries',
      'The Indian Constitution & Understanding Secularism',
      'Parliament and the Making of Laws & Judiciary'
    ],
    'English': [
      'The Best Christmas Present in the World',
      'The Tsunami & Glimpses of the Past',
      'Bepin Choudhury’s Lapse of Memory',
      'The Summit Within & A Short Monsoon Diary',
      'Comprehension, Letter & Paragraph Writing',
      'Grammar: Active-Passive Voice, Tenses & Prepositions'
    ]
  },
  '7th': {
    'Physics': ['Heat', 'Motion and Time', 'Electric Current and its Effects', 'Light'],
    'Chemistry': ['Acids, Bases and Salts', 'Physical and Chemical Changes', 'Wastewater Story'],
    'Biology': ['Nutrition in Plants', 'Nutrition in Animals', 'Respiration in Organisms', 'Transportation in Animals and Plants', 'Reproduction in Plants', 'Forests: Our Lifeline'],
    'Mathematics': ['Integers', 'Fractions and Decimals', 'Data Handling', 'Simple Equations', 'Lines and Angles', 'The Triangle and its Properties', 'Comparing Quantities', 'Rational Numbers', 'Perimeter and Area', 'Algebraic Expressions', 'Exponents and Powers', 'Symmetry', 'Visualising Solid Shapes'],
    'Science': ['Nutrition in Plants', 'Nutrition in Animals', 'Heat', 'Acids, Bases and Salts', 'Physical and Chemical Changes', 'Respiration in Organisms', 'Transportation in Animals and Plants', 'Reproduction in Plants', 'Motion and Time', 'Electric Current and its Effects', 'Light', 'Forests: Our Lifeline', 'Wastewater Story'],
    'Social Science': ['Tracing Changes Through a Thousand Years', 'Kings and Kingdoms & Delhi 12th–15th Century', 'The Mughals (16th to 17th Century)', 'Environment & Inside Our Earth', 'Air & Water', 'On Equality & Role of the Government in Health', 'Understanding Media & Markets Around Us'],
    'English': ['Three Questions & A Gift of Chappals', 'Gopal and the Hilsa Fish & Quality', 'Expert Detectives & The Invention of Vita-Wonk', 'Comprehension, Notice & Story Writing', 'Grammar: Tenses, Conjunctions & Reported Speech']
  },
  '6th': {
    'Physics': ['Motion and Measurement of Distances', 'Light, Shadows and Reflections', 'Electricity and Circuits', 'Fun with Magnets'],
    'Chemistry': ['Sorting Materials into Groups', 'Separation of Substances', 'Air Around Us'],
    'Biology': ['Components of Food', 'Getting to Know Plants', 'Body Movements', 'The Living Organisms — Characteristics and Habitats'],
    'Mathematics': ['Knowing Our Numbers', 'Whole Numbers', 'Playing with Numbers', 'Basic Geometrical Ideas', 'Understanding Elementary Shapes', 'Integers', 'Fractions', 'Decimals', 'Data Handling', 'Mensuration', 'Algebra', 'Ratio and Proportion'],
    'Science': ['Components of Food', 'Sorting Materials into Groups', 'Separation of Substances', 'Getting to Know Plants', 'Body Movements', 'The Living Organisms and Their Surroundings', 'Motion and Measurement of Distances', 'Light, Shadows and Reflections', 'Electricity and Circuits', 'Fun with Magnets', 'Air Around Us'],
    'Social Science': ['What, Where, How and When?', 'From Hunting–Gathering to Growing Food', 'In the Earliest Cities', 'The Earth in the Solar System & Globe: Latitudes and Longitudes', 'Motions of the Earth & Maps', 'Understanding Diversity & What is Government?', 'Panchayati Raj & Rural/Urban Administration'],
    'English': ['Who Did Patrick’s Homework?', 'How the Dog Found Himself a New Master!', 'Taro’s Reward & An Indian-American Woman in Space', 'A Different Kind of School & Fair Play', 'Comprehension, Letter & Paragraph Writing', 'Grammar: Nouns, Pronouns, Verbs & Tenses']
  }
};

// Board-specific chapter overrides so selecting NEET / JEE / ICSE / State Board visibly updates chapters
const BOARD_SPECIFIC_OVERRIDES = {
  'NEET': {
    '12th': {
      'Physics': [
        'Electrostatics: Electric Charges and Fields',
        'Electrostatic Potential and Capacitance',
        'Current Electricity',
        'Moving Charges and Magnetism',
        'Magnetism and Matter',
        'Electromagnetic Induction',
        'Alternating Current',
        'Electromagnetic Waves',
        'Ray Optics and Optical Instruments',
        'Wave Optics',
        'Dual Nature of Radiation and Matter',
        'Atoms and Nuclei',
        'Electronic Devices (Semiconductors & Logic Gates)',
        'Experimental Skills (Vernier, Screw Gauge, Meter Bridge)'
      ],
      'Chemistry': [
        'Solutions',
        'Electrochemistry',
        'Chemical Kinetics',
        'The p-Block Elements (Groups 13 to 18)',
        'The d- and f-Block Elements',
        'Coordination Compounds',
        'Purification and Characterisation of Organic Compounds',
        'Haloalkanes and Haloarenes',
        'Alcohols, Phenols and Ethers',
        'Aldehydes, Ketones and Carboxylic Acids',
        'Organic Compounds Containing Nitrogen (Amines)',
        'Biomolecules',
        'Principles Related to Practical Chemistry'
      ],
      'Biology': [
        'Sexual Reproduction in Flowering Plants',
        'Human Reproduction',
        'Reproductive Health',
        'Principles of Inheritance and Variation',
        'Molecular Basis of Inheritance',
        'Evolution',
        'Human Health and Disease',
        'Microbes in Human Welfare',
        'Biotechnology: Principles and Processes',
        'Biotechnology and its Applications',
        'Organisms and Populations',
        'Ecosystem',
        'Biodiversity and Conservation'
      ]
    },
    '11th': {
      'Physics': [
        'Physics and Measurement',
        'Kinematics (Motion in 1D & 2D)',
        'Laws of Motion',
        'Work, Energy and Power',
        'Rotational Motion',
        'Gravitation',
        'Properties of Solids and Liquids',
        'Thermodynamics',
        'Kinetic Theory of Gases',
        'Oscillations and Waves'
      ],
      'Chemistry': [
        'Some Basic Concepts in Chemistry',
        'Atomic Structure',
        'Chemical Bonding and Molecular Structure',
        'Chemical Thermodynamics',
        'Equilibrium',
        'Redox Reactions',
        'Classification of Elements and Periodicity in Properties',
        'Some Basic Principles of Organic Chemistry',
        'Hydrocarbons'
      ],
      'Biology': [
        'Diversity in Living World',
        'Structural Organisation in Plants and Animals',
        'Cell Structure and Function',
        'Plant Physiology (Photosynthesis, Respiration & Growth)',
        'Human Physiology (Breathing, Circulation, Excretion, Locomotion, Neural & Endocrine)'
      ]
    }
  },
  'JEE': {
    '12th': {
      'Physics': [
        'Electrostatics & Gauss’s Law',
        'Capacitors and Dielectrics',
        'Current Electricity & DC Circuits',
        'Magnetic Effects of Current and Magnetism',
        'Electromagnetic Induction',
        'Alternating Current Circuits',
        'Electromagnetic Waves',
        'Geometrical (Ray) Optics & Optical Instruments',
        'Wave Optics (Interference, Diffraction & Polarisation)',
        'Dual Nature of Matter and Radiation',
        'Atoms and Nuclei',
        'Semiconductor Electronic Devices',
        'Experimental Physics & Error Analysis'
      ],
      'Chemistry': [
        'Solutions and Colligative Properties',
        'Electrochemistry',
        'Chemical Kinetics',
        'd- and f-Block Elements',
        'Coordination Compounds',
        'Organic Compounds Containing Halogens',
        'Alcohols, Phenols and Ethers',
        'Aldehydes, Ketones and Carboxylic Acids',
        'Organic Compounds Containing Nitrogen',
        'Biomolecules & Practical Organic Chemistry'
      ],
      'Mathematics': [
        'Relations and Functions',
        'Inverse Trigonometric Functions',
        'Matrices and Determinants',
        'Limits, Continuity and Differentiability',
        'Applications of Derivatives',
        'Indefinite and Definite Integrals',
        'Applications of Integrals (Area Under Curves)',
        'Differential Equations',
        'Vector Algebra',
        'Three Dimensional Geometry',
        'Probability & Bayes’ Theorem'
      ]
    },
    '11th': {
      'Physics': [
        'Units, Dimensions and Error Analysis',
        'Kinematics (1D, 2D & Relative Motion)',
        'Laws of Motion and Friction',
        'Work, Energy, Power and Collisions',
        'Centre of Mass and Rotational Mechanics',
        'Gravitation',
        'Elasticity and Fluid Mechanics',
        'Thermal Properties, Calorimetry & Heat Transfer',
        'Thermodynamics and Kinetic Theory of Gases',
        'Simple Harmonic Motion and Mechanical Waves'
      ],
      'Mathematics': [
        'Sets, Relations and Functions',
        'Complex Numbers and Quadratic Equations',
        'Permutations and Combinations',
        'Binomial Theorem and its Simple Applications',
        'Sequence and Series (AP, GP, AGP)',
        'Straight Lines and Pair of Straight Lines',
        'Circles and Conic Sections (Parabola, Ellipse, Hyperbola)',
        'Trigonometric Ratios, Identities and Equations',
        'Limits and Derivatives',
        'Statistics and Measures of Dispersion'
      ]
    }
  },
  'ICSE': {
    '10th': {
      'Physics': [
        'Force (Turning Forces & Uniform Circular Motion)',
        'Work, Energy and Power',
        'Machines (Levers & Pulleys)',
        'Refraction of Light at Plane Surfaces',
        'Refraction through a Lens',
        'Spectrum',
        'Sound (Echoes, Vibrations & Resonance)',
        'Current Electricity',
        'Household Circuits',
        'Electro-magnetism',
        'Calorimetry',
        'Radioactivity'
      ],
      'Chemistry': [
        'Periodic Properties and Variations of Properties',
        'Chemical Bonding',
        'Study of Acids, Bases and Salts',
        'Analytical Chemistry',
        'Mole Concept and Stoichiometry',
        'Electrolysis',
        'Metallurgy',
        'Study of Compounds: Hydrogen Chloride',
        'Study of Compounds: Ammonia',
        'Study of Compounds: Nitric Acid',
        'Study of Compounds: Sulphuric Acid',
        'Organic Chemistry'
      ],
      'Biology': [
        'Cell Cycle, Cell Division and Structure of Chromosomes',
        'Genetics – Some Basic Fundamentals',
        'Absorption by Roots',
        'Transpiration',
        'Photosynthesis',
        'Chemical Coordination in Plants',
        'The Circulatory System',
        'The Excretory System',
        'The Nervous System & Sense Organs',
        'The Endocrine System',
        'The Reproductive System',
        'Population & Pollution'
      ],
      'Mathematics': [
        'Goods and Services Tax (GST)',
        'Banking (Recurring Deposit Accounts)',
        'Shares and Dividends',
        'Linear Inequations',
        'Quadratic Equations',
        'Ratio and Proportion',
        'Factorisation of Polynomials',
        'Matrices',
        'Arithmetic and Geometric Progressions',
        'Reflection & Section/Mid-Point Formula',
        'Equation of a Line',
        'Similarity & Loci',
        'Circles & Tangents',
        'Mensuration (Cylinder, Cone & Sphere)',
        'Trigonometry & Heights and Distances',
        'Measures of Central Tendency & Probability'
      ]
    },
    '12th': {
      'Physics': [
        'Electrostatics (Electric Charges, Fields & Potential)',
        'Current Electricity (Kirchhoff’s Laws & Potentiometer)',
        'Magnetic Effects of Current and Magnetism',
        'Electromagnetic Induction and Alternating Currents',
        'Electromagnetic Waves',
        'Optics (Ray & Wave Optics)',
        'Dual Nature of Radiation and Matter',
        'Atoms and Nuclei',
        'Electronic Devices (Semiconductors & Diodes)'
      ]
    }
  },
  'State Board': {
    '12th': {
      'Physics': [
        'Electric Charges and Fields (PUC II - Ch 1)',
        'Electrostatic Potential and Capacitance (PUC II - Ch 2)',
        'Current Electricity (PUC II - Ch 3)',
        'Moving Charges and Magnetism (PUC II - Ch 4)',
        'Magnetism and Matter (PUC II - Ch 5)',
        'Electromagnetic Induction (PUC II - Ch 6)',
        'Alternating Current (PUC II - Ch 7)',
        'Electromagnetic Waves (PUC II - Ch 8)',
        'Ray Optics and Optical Instruments (PUC II - Ch 9)',
        'Wave Optics (PUC II - Ch 10)',
        'Dual Nature of Radiation and Matter (PUC II - Ch 11)',
        'Atoms (PUC II - Ch 12)',
        'Nuclei (PUC II - Ch 13)',
        'Semiconductor Electronics (PUC II - Ch 14)'
      ],
      'Chemistry': [
        'Solutions (PUC II - Ch 1)',
        'Electrochemistry (PUC II - Ch 2)',
        'Chemical Kinetics (PUC II - Ch 3)',
        'The d- and f-Block Elements (PUC II - Ch 4)',
        'Coordination Compounds (PUC II - Ch 5)',
        'Haloalkanes and Haloarenes (PUC II - Ch 6)',
        'Alcohols, Phenols and Ethers (PUC II - Ch 7)',
        'Aldehydes, Ketones and Carboxylic Acids (PUC II - Ch 8)',
        'Amines (PUC II - Ch 9)',
        'Biomolecules (PUC II - Ch 10)'
      ],
      'Biology': [
        'Sexual Reproduction in Flowering Plants (PUC II - Ch 1)',
        'Human Reproduction (PUC II - Ch 2)',
        'Reproductive Health (PUC II - Ch 3)',
        'Principles of Inheritance and Variation (PUC II - Ch 4)',
        'Molecular Basis of Inheritance (PUC II - Ch 5)',
        'Evolution (PUC II - Ch 6)',
        'Human Health and Disease (PUC II - Ch 7)',
        'Microbes in Human Welfare (PUC II - Ch 8)',
        'Biotechnology: Principles and Processes (PUC II - Ch 9)',
        'Biotechnology and its Applications (PUC II - Ch 10)',
        'Organisms and Populations (PUC II - Ch 11)',
        'Ecosystem (PUC II - Ch 12)',
        'Biodiversity and Conservation (PUC II - Ch 13)'
      ],
      'Mathematics': [
        'Relations and Functions (PUC II - Ch 1)',
        'Inverse Trigonometric Functions (PUC II - Ch 2)',
        'Matrices (PUC II - Ch 3)',
        'Determinants (PUC II - Ch 4)',
        'Continuity and Differentiability (PUC II - Ch 5)',
        'Applications of Derivatives (PUC II - Ch 6)',
        'Integrals (PUC II - Ch 7)',
        'Applications of Integrals (PUC II - Ch 8)',
        'Differential Equations (PUC II - Ch 9)',
        'Vector Algebra (PUC II - Ch 10)',
        'Three Dimensional Geometry (PUC II - Ch 11)',
        'Linear Programming (PUC II - Ch 12)',
        'Probability (PUC II - Ch 13)'
      ]
    },
    '11th': {
      'Physics': [
        'Units and Measurements (PUC I - Ch 1)',
        'Motion in a Straight Line (PUC I - Ch 2)',
        'Motion in a Plane (PUC I - Ch 3)',
        'Laws of Motion (PUC I - Ch 4)',
        'Work, Energy and Power (PUC I - Ch 5)',
        'System of Particles and Rotational Motion (PUC I - Ch 6)',
        'Gravitation (PUC I - Ch 7)',
        'Mechanical Properties of Solids (PUC I - Ch 8)',
        'Mechanical Properties of Fluids (PUC I - Ch 9)',
        'Thermal Properties of Matter (PUC I - Ch 10)',
        'Thermodynamics (PUC I - Ch 11)',
        'Kinetic Theory (PUC I - Ch 12)',
        'Oscillations (PUC I - Ch 13)',
        'Waves (PUC I - Ch 14)'
      ]
    },
    '10th': {
      'Science': [
        'Chemical Reactions and Equations (SSLC)',
        'Acids, Bases and Salts (SSLC)',
        'Metals and Non-metals (SSLC)',
        'Carbon and its Compounds (SSLC)',
        'Life Processes (SSLC)',
        'Control and Coordination (SSLC)',
        'How do Organisms Reproduce? (SSLC)',
        'Heredity and Evolution (SSLC)',
        'Light – Reflection and Refraction (SSLC)',
        'The Human Eye and the Colourful World (SSLC)',
        'Electricity (SSLC)',
        'Magnetic Effects of Electric Current (SSLC)',
        'Our Environment (SSLC)'
      ]
    }
  }
};

export function getChaptersForCurriculum(standard = '10th', subject = 'Science', board = 'CBSE') {
  const grade = normalizeClassLevel(standard);
  const normBoard = normalizeBoard(board);
  const subj = String(subject || 'Science').trim();

  // 1. Exact board + grade + subject match
  const boardOverride = BOARD_SPECIFIC_OVERRIDES[normBoard]?.[grade]?.[subj];
  if (Array.isArray(boardOverride) && boardOverride.length > 0) {
    return { grade, board: normBoard, lessons: boardOverride };
  }

  // 2. Exact grade + subject match from CBSE/NCERT base catalog
  const baseMatch = BASE_CBSE_CHAPTERS[grade]?.[subj];
  if (Array.isArray(baseMatch) && baseMatch.length > 0) {
    return { grade, board: normBoard, lessons: baseMatch };
  }

  // 3. Fallback within same grade (e.g., Science if unknown subject) or 10th for same subject
  const fallbackSameSubject = BASE_CBSE_CHAPTERS['10th']?.[subj] || BASE_CBSE_CHAPTERS['12th']?.[subj];
  if (Array.isArray(fallbackSameSubject) && fallbackSameSubject.length > 0) {
    return { grade, board: normBoard, lessons: fallbackSameSubject };
  }

  return {
    grade,
    board: normBoard,
    lessons: [
      `${subj} – Unit 1: Core Concepts`,
      `${subj} – Unit 2: Principles & Theory`,
      `${subj} – Unit 3: Applications & Problem Solving`,
      `${subj} – Unit 4: Comprehensive Review`
    ]
  };
}
