import sys
import os
import json

backend_dir = os.path.dirname(os.path.abspath(__file__))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from app.database import SessionLocal, Base, engine
from app.models import Medicine, Pharmacy, PharmacyStock

MEDICINES_DATA = """[
  {
    "id": "soliris",
    "name": "Soliris",
    "generic": "Eculizumab",
    "form": "Injection",
    "strength": "300 mg / 30 mL",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 42000.0,
    "description": "Terminal complement inhibitor monoclonal antibody for Paroxysmal Nocturnal Hemoglobinuria (PNH) and Atypical Hemolytic Uremic Syndrome (aHUS).",
    "uses": [
      "Paroxysmal Nocturnal Hemoglobinuria",
      "aHUS",
      "Refractory Myasthenia Gravis"
    ],
    "dosage": "Intravenous infusion according to clinical protocol by hematologist/neurologist.",
    "side_effects": [
      "Risk of serious meningococcal infection",
      "Headache",
      "Nausea"
    ],
    "storage": "Store refrigerated at 2\u00b0C to 8\u00b0C. Do not freeze.",
    "popular": true
  },
  {
    "id": "spinraza",
    "name": "Spinraza",
    "generic": "Nusinersen",
    "form": "Injection",
    "strength": "12 mg / 5 mL",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 85000.0,
    "description": "Antisense oligonucleotide (ASO) for treatment of Spinal Muscular Atrophy (SMA) across pediatric and adult patients.",
    "uses": [
      "Spinal Muscular Atrophy Type 1, 2, and 3",
      "Motor neuron protection"
    ],
    "dosage": "Intrathecal injection by lumbar puncture under specialist supervision.",
    "side_effects": [
      "Post-lumbar puncture headache",
      "Back pain",
      "Thrombocytopenia risk"
    ],
    "storage": "Store refrigerated at 2\u00b0C to 8\u00b0C in original carton.",
    "popular": true
  },
  {
    "id": "trikafta",
    "name": "Trikafta",
    "generic": "Elexacaftor, Tezacaftor and Ivacaftor",
    "form": "Tablet",
    "strength": "100 mg / 50 mg / 75 mg",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 62000.0,
    "description": "Targeted triple-combination CFTR modulator for Cystic Fibrosis patients carrying at least one F508del mutation.",
    "uses": [
      "Cystic Fibrosis (F508del genetic mutation)"
    ],
    "dosage": "2 morning tablets and 1 evening tablet taken with fat-containing meal.",
    "side_effects": [
      "Elevated ALT/AST enzymes",
      "Headache",
      "Upper respiratory congestion"
    ],
    "storage": "Store at 20\u00b0C to 25\u00b0C.",
    "popular": true
  },
  {
    "id": "syprine",
    "name": "Syprine",
    "generic": "Trientine Hydrochloride",
    "form": "Capsule",
    "strength": "250 mg",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 2850.0,
    "description": "Oral copper-chelating agent for patients with Wilson's disease intolerant to penicillamine.",
    "uses": [
      "Wilson's Disease (copper overload)",
      "Hepatic copper chelation"
    ],
    "dosage": "750 mg to 1250 mg daily divided in 2-4 doses on empty stomach.",
    "side_effects": [
      "Iron deficiency anemia",
      "Rash",
      "Abdominal cramps"
    ],
    "storage": "Store refrigerated at 2\u00b0C to 8\u00b0C.",
    "popular": true
  },
  {
    "id": "artamin-250",
    "name": "Artamin",
    "generic": "D-Penicillamine",
    "form": "Capsule",
    "strength": "250 mg",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 380.0,
    "description": "Heavy metal chelating agent that promotes urinary excretion of copper in Wilson's disease and cystine in cystinuria.",
    "uses": [
      "Wilson's Disease",
      "Cystinuria and cystine calculi",
      "Severe Rheumatoid Arthritis"
    ],
    "dosage": "Take on empty stomach 1 hour before or 2 hours after meals.",
    "side_effects": [
      "Bone marrow suppression",
      "Proteinuria",
      "Taste impairment"
    ],
    "storage": "Store in dry place below 25\u00b0C.",
    "popular": false
  },
  {
    "id": "fabrazyme",
    "name": "Fabrazyme",
    "generic": "Agalsidase Beta",
    "form": "Injection",
    "strength": "35 mg",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 38000.0,
    "description": "Enzyme replacement therapy for Fabry disease, reducing globotriaosylceramide (GL-3) accumulation.",
    "uses": [
      "Fabry Disease enzyme replacement",
      "Renal and cardiac failure prevention in Fabry"
    ],
    "dosage": "1 mg/kg IV infusion every 2 weeks.",
    "side_effects": [
      "Infusion-related pyrexia",
      "Chills",
      "Paresthesia"
    ],
    "storage": "Refrigerate at 2\u00b0C to 8\u00b0C. Do not freeze.",
    "popular": false
  },
  {
    "id": "cerezyme",
    "name": "Cerezyme",
    "generic": "Imiglucerase",
    "form": "Injection",
    "strength": "400 Units",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 45000.0,
    "description": "Recombinant human macrophage-targeted enzyme replacement for Type 1 Gaucher disease.",
    "uses": [
      "Type 1 Gaucher Disease (Splenomegaly, Anemia, Bone disease)"
    ],
    "dosage": "60 Units/kg every 2 weeks by IV infusion.",
    "side_effects": [
      "Flushing",
      "Transient pruritus",
      "Hypersensitivity"
    ],
    "storage": "Store refrigerated at 2\u00b0C to 8\u00b0C.",
    "popular": false
  },
  {
    "id": "orfadin",
    "name": "Orfadin",
    "generic": "Nitisinone",
    "form": "Capsule",
    "strength": "10 mg",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 9500.0,
    "description": "HPPD inhibitor used with dietary restriction for Hereditary Tyrosinemia Type 1 (HT-1).",
    "uses": [
      "Hereditary Tyrosinemia Type 1 (HT-1)"
    ],
    "dosage": "1 mg/kg/day divided in 2 daily doses 1 hour before meals.",
    "side_effects": [
      "Elevated tyrosine levels",
      "Corneal opacities",
      "Photophobia"
    ],
    "storage": "Refrigerate at 2\u00b0C to 8\u00b0C.",
    "popular": false
  },
  {
    "id": "cinryze",
    "name": "Cinryze",
    "generic": "C1 Esterase Inhibitor (Human)",
    "form": "Injection",
    "strength": "500 Units",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 31000.0,
    "description": "Concentrated C1 esterase inhibitor for routine prophylaxis of Hereditary Angioedema (HAE) attacks.",
    "uses": [
      "Hereditary Angioedema attack prevention",
      "Laryngeal edema prophylaxis"
    ],
    "dosage": "1000 Units IV every 3 to 4 days.",
    "side_effects": [
      "Headache",
      "Nausea",
      "Thrombosis risk"
    ],
    "storage": "Store at 2\u00b0C to 8\u00b0C.",
    "popular": false
  },
  {
    "id": "firazyr",
    "name": "Firazyr",
    "generic": "Icatibant",
    "form": "Injection",
    "strength": "30 mg / 3 mL",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 28000.0,
    "description": "Bradykinin B2 receptor antagonist for subcutaneous rescue treatment of acute Hereditary Angioedema attacks.",
    "uses": [
      "Acute attacks of Hereditary Angioedema (HAE)"
    ],
    "dosage": "30 mg subcutaneous slow injection into abdomen at onset.",
    "side_effects": [
      "Injection site erythema, burning, and swelling"
    ],
    "storage": "Store below 25\u00b0C. Do not freeze.",
    "popular": false
  },
  {
    "id": "rilutek",
    "name": "Rilutek",
    "generic": "Riluzole",
    "form": "Tablet",
    "strength": "50 mg",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 1450.0,
    "description": "Glutamate release inhibitor to extend survival in Amyotrophic Lateral Sclerosis (ALS).",
    "uses": [
      "Amyotrophic Lateral Sclerosis (ALS / Motor Neuron Disease)"
    ],
    "dosage": "50 mg every 12 hours on empty stomach.",
    "side_effects": [
      "Asthenia",
      "Nausea",
      "Elevated ALT transaminases"
    ],
    "storage": "Store below 25\u00b0C away from light.",
    "popular": true
  },
  {
    "id": "ambisome",
    "name": "AmBisome",
    "generic": "Amphotericin B Liposomal",
    "form": "Injection",
    "strength": "50 mg",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 6800.0,
    "description": "Liposomal lipid-bilayer antifungal for severe systemic mycoses and Mucormycosis (Black Fungus).",
    "uses": [
      "Mucormycosis",
      "Invasive Aspergillosis",
      "Visceral Leishmaniasis"
    ],
    "dosage": "3 to 5 mg/kg IV infusion daily with dedicated line filter.",
    "side_effects": [
      "Hypokalemia",
      "Creatinine elevation",
      "Infusion rigors"
    ],
    "storage": "Store intact vials below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "colistin-2m",
    "name": "Colistimethate Sodium",
    "generic": "Colistin",
    "form": "Injection",
    "strength": "2 Million IU",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 1850.0,
    "description": "Last-resort polymyxin antibiotic for carbapenem-resistant Gram-negative bacterial infections.",
    "uses": [
      "MDR Klebsiella and Pseudomonas sepsis",
      "Hospital pneumonia"
    ],
    "dosage": "Weight-based IV infusion divided in 2-3 daily doses with renal monitoring.",
    "side_effects": [
      "Nephrotoxicity",
      "Neurotoxicity",
      "Bronchospasm if inhaled"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": false
  },
  {
    "id": "dantrium",
    "name": "Dantrium",
    "generic": "Dantrolene Sodium",
    "form": "Injection",
    "strength": "20 mg",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 7500.0,
    "description": "Ryanodine receptor antagonist and emergency antidote for Malignant Hyperthermia during anesthesia.",
    "uses": [
      "Malignant Hyperthermia crisis",
      "Neuroleptic Malignant Syndrome"
    ],
    "dosage": "Continuous rapid IV push starting at 1 mg/kg up to 10 mg/kg.",
    "side_effects": [
      "Muscle weakness",
      "Drowsiness",
      "Phlebitis"
    ],
    "storage": "Store at 15\u00b0C to 30\u00b0C.",
    "popular": false
  },
  {
    "id": "pam-injection",
    "name": "Pam Injection",
    "generic": "Pralidoxime Iodide (2-PAM)",
    "form": "Injection",
    "strength": "1000 mg",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 450.0,
    "description": "Cholinesterase reactivator antidote for acute organophosphate pesticide and nerve agent poisoning.",
    "uses": [
      "Organophosphate poisoning antidote",
      "Muscle twitching reversal"
    ],
    "dosage": "1 to 2 g IV infusion in saline over 30 minutes alongside atropine.",
    "side_effects": [
      "Tachycardia",
      "Blurred vision",
      "Hypertension"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": false
  },
  {
    "id": "desferal",
    "name": "Desferal",
    "generic": "Deferoxamine Mesylate",
    "form": "Injection",
    "strength": "500 mg",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 890.0,
    "description": "Chelating agent for acute iron intoxication and chronic iron overload in Thalassemia Major.",
    "uses": [
      "Thalassemia chronic iron overload",
      "Acute pediatric iron poisoning"
    ],
    "dosage": "Subcutaneous or IV infusion via portable pump over 8-12 hours.",
    "side_effects": [
      "Auditory & visual toxicity (annual checks needed)",
      "Local irritation"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": false
  },
  {
    "id": "ferriprox",
    "name": "Ferriprox",
    "generic": "Deferiprone",
    "form": "Tablet",
    "strength": "500 mg",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 1250.0,
    "description": "Oral iron chelator particularly effective in removing toxic iron from cardiac myocytes in Thalassemia.",
    "uses": [
      "Transfusional iron overload",
      "Cardiac siderosis in Thalassemia Major"
    ],
    "dosage": "75 to 100 mg/kg/day divided into 3 doses with meals.",
    "side_effects": [
      "Agranulocytosis/neutropenia (weekly CBC required)",
      "Arthropathy"
    ],
    "storage": "Store below 25\u00b0C away from moisture.",
    "popular": false
  },
  {
    "id": "exjade",
    "name": "Exjade",
    "generic": "Deferasirox",
    "form": "Tablet",
    "strength": "500 mg",
    "category": "Rare & Orphan",
    "prescription_required": true,
    "base_price": 2400.0,
    "description": "Once-daily oral tridentate iron chelator that binds iron with high affinity for fecal excretion.",
    "uses": [
      "Chronic iron overload due to blood transfusions",
      "Non-transfusion-dependent Thalassemia"
    ],
    "dosage": "14 to 28 mg/kg once daily on empty stomach 30 mins before food.",
    "side_effects": [
      "Renal impairment",
      "GI bleeding risk",
      "Elevated transaminases"
    ],
    "storage": "Store below 30\u00b0C in blister pack.",
    "popular": true
  },
  {
    "id": "glivec-400",
    "name": "Glivec",
    "generic": "Imatinib Mesylate",
    "form": "Tablet",
    "strength": "400 mg",
    "category": "Oncology",
    "prescription_required": true,
    "base_price": 2600.0,
    "description": "BCR-ABL tyrosine kinase inhibitor for Philadelphia chromosome-positive Chronic Myeloid Leukemia.",
    "uses": [
      "Chronic Myeloid Leukemia (CML)",
      "Gastrointestinal Stromal Tumors (GIST)"
    ],
    "dosage": "Take 1 tablet daily with a large glass of water during a meal.",
    "side_effects": [
      "Fluid retention & periorbital edema",
      "Muscle cramps",
      "Nausea"
    ],
    "storage": "Store below 30\u00b0C.",
    "popular": true
  },
  {
    "id": "keytruda",
    "name": "Keytruda",
    "generic": "Pembrolizumab",
    "form": "Injection",
    "strength": "100 mg / 4 mL",
    "category": "Oncology",
    "prescription_required": true,
    "base_price": 95000.0,
    "description": "Anti-PD-1 checkpoint inhibitor immunotherapy enabling T-cells to identify and eliminate cancer cells.",
    "uses": [
      "Advanced Melanoma",
      "Non-Small Cell Lung Cancer",
      "Head & Neck Cancer"
    ],
    "dosage": "200 mg every 3 weeks or 400 mg every 6 weeks by 30-min IV infusion.",
    "side_effects": [
      "Immune-mediated pneumonitis/colitis",
      "Fatigue",
      "Rash"
    ],
    "storage": "Refrigerate at 2\u00b0C to 8\u00b0C. Protect from light.",
    "popular": true
  },
  {
    "id": "herceptin-440",
    "name": "Herceptin",
    "generic": "Trastuzumab",
    "form": "Injection",
    "strength": "440 mg",
    "category": "Oncology",
    "prescription_required": true,
    "base_price": 54000.0,
    "description": "Targeted anti-HER2 monoclonal antibody for HER2-overexpressing early and metastatic breast cancer.",
    "uses": [
      "HER2-positive Breast Cancer",
      "HER2-positive Gastric Adenocarcinoma"
    ],
    "dosage": "Weight-based IV infusion every 3 weeks under echocardiogram monitoring.",
    "side_effects": [
      "Cardiomyopathy (LVEF monitoring required)",
      "Infusion reactions"
    ],
    "storage": "Refrigerate at 2\u00b0C to 8\u00b0C.",
    "popular": true
  },
  {
    "id": "mabthera-500",
    "name": "MabThera",
    "generic": "Rituximab",
    "form": "Injection",
    "strength": "500 mg / 50 mL",
    "category": "Oncology",
    "prescription_required": true,
    "base_price": 38000.0,
    "description": "Anti-CD20 monoclonal antibody that depletes B-cells in Non-Hodgkin Lymphoma and CLL.",
    "uses": [
      "Non-Hodgkin Lymphoma",
      "Chronic Lymphocytic Leukemia",
      "Severe Rheumatoid Arthritis"
    ],
    "dosage": "375 mg/m2 IV infusion protocol with premedication (antihistamine + paracetamol).",
    "side_effects": [
      "Severe infusion reaction",
      "Infection risk (Hepatitis B reactivation)"
    ],
    "storage": "Store at 2\u00b0C to 8\u00b0C.",
    "popular": true
  },
  {
    "id": "avastin-400",
    "name": "Avastin",
    "generic": "Bevacizumab",
    "form": "Injection",
    "strength": "400 mg / 16 mL",
    "category": "Oncology",
    "prescription_required": true,
    "base_price": 42000.0,
    "description": "VEGF inhibitor that prevents tumor angiogenesis (new blood vessel growth) in advanced cancers.",
    "uses": [
      "Colorectal Cancer",
      "Glioblastoma",
      "Non-Small Cell Lung Cancer",
      "Renal Cell Carcinoma"
    ],
    "dosage": "5 to 15 mg/kg IV infusion every 2 or 3 weeks.",
    "side_effects": [
      "Hypertension",
      "Proteinuria",
      "Impaired wound healing"
    ],
    "storage": "Store refrigerated at 2\u00b0C to 8\u00b0C.",
    "popular": false
  },
  {
    "id": "revlimid-25",
    "name": "Revlimid",
    "generic": "Lenalidomide",
    "form": "Capsule",
    "strength": "25 mg",
    "category": "Oncology",
    "prescription_required": true,
    "base_price": 7500.0,
    "description": "Immunomodulatory antineoplastic agent for Multiple Myeloma and Myelodysplastic Syndromes.",
    "uses": [
      "Multiple Myeloma",
      "Myelodysplastic Syndromes with 5q deletion"
    ],
    "dosage": "25 mg once daily on days 1-21 of repeated 28-day cycles with dexamethasone.",
    "side_effects": [
      "Deep vein thrombosis (aspirin/heparin required)",
      "Neutropenia",
      "Teratogenicity"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "tagrisso-80",
    "name": "Tagrisso",
    "generic": "Osimertinib",
    "form": "Tablet",
    "strength": "80 mg",
    "category": "Oncology",
    "prescription_required": true,
    "base_price": 68000.0,
    "description": "Third-generation CNS-active EGFR-TKI for EGFR T790M mutation-positive Non-Small Cell Lung Cancer.",
    "uses": [
      "EGFR-mutated Non-Small Cell Lung Cancer"
    ],
    "dosage": "Take 1 tablet (80 mg) once daily with or without food.",
    "side_effects": [
      "Interstitial lung disease risk",
      "QTc prolongation",
      "Diarrhea"
    ],
    "storage": "Store below 30\u00b0C.",
    "popular": true
  },
  {
    "id": "prograf-1",
    "name": "Prograf",
    "generic": "Tacrolimus",
    "form": "Capsule",
    "strength": "1 mg",
    "category": "Immunology",
    "prescription_required": true,
    "base_price": 540.0,
    "description": "Calcineurin inhibitor for prophylaxis of organ rejection in kidney, liver, and heart allografts.",
    "uses": [
      "Kidney & liver transplant anti-rejection",
      "Nephrotic syndrome"
    ],
    "dosage": "Take twice daily exactly 12 hours apart on empty stomach. Monitor blood levels.",
    "side_effects": [
      "Tremor",
      "Nephrotoxicity",
      "Hyperglycemia"
    ],
    "storage": "Store at 25\u00b0C in moisture-proof pack.",
    "popular": true
  },
  {
    "id": "cellcept-500",
    "name": "CellCept",
    "generic": "Mycophenolate Mofetil",
    "form": "Tablet",
    "strength": "500 mg",
    "category": "Immunology",
    "prescription_required": true,
    "base_price": 720.0,
    "description": "Inosine monophosphate dehydrogenase inhibitor preventing allogeneic organ rejection and Lupus Nephritis.",
    "uses": [
      "Transplant rejection prophylaxis",
      "Lupus Nephritis",
      "Refractory vasculitis"
    ],
    "dosage": "Take 1 g (two 500 mg tablets) twice daily on empty stomach.",
    "side_effects": [
      "Diarrhea",
      "Leukopenia",
      "Opportunistic infection risk"
    ],
    "storage": "Store between 15\u00b0C and 30\u00b0C.",
    "popular": true
  },
  {
    "id": "neoral-50",
    "name": "Neoral",
    "generic": "Cyclosporine",
    "form": "Capsule",
    "strength": "50 mg",
    "category": "Immunology",
    "prescription_required": true,
    "base_price": 620.0,
    "description": "Microemulsion formulation of cyclosporine for organ transplantation, aplastic anemia, and psoriasis.",
    "uses": [
      "Transplant rejection",
      "Severe Aplastic Anemia",
      "Refractory Psoriasis"
    ],
    "dosage": "Twice daily at consistent times with consistent relation to meals.",
    "side_effects": [
      "Renal dysfunction",
      "Hypertension",
      "Gingival hyperplasia"
    ],
    "storage": "Store in original foil blister below 25\u00b0C.",
    "popular": false
  },
  {
    "id": "imuran-50",
    "name": "Imuran",
    "generic": "Azathioprine",
    "form": "Tablet",
    "strength": "50 mg",
    "category": "Immunology",
    "prescription_required": true,
    "base_price": 180.0,
    "description": "Purine antimetabolite immunosuppressive agent for inflammatory bowel disease, systemic lupus, and rheumatoid arthritis.",
    "uses": [
      "Ulcerative Colitis & Crohn's Disease",
      "Systemic Lupus Erythematosus",
      "Rheumatoid Arthritis"
    ],
    "dosage": "1 to 2.5 mg/kg daily taken with food. TPMT enzyme testing recommended.",
    "side_effects": [
      "Myelosuppression",
      "Hepatotoxicity",
      "Pancreatitis"
    ],
    "storage": "Store below 25\u00b0C away from light.",
    "popular": true
  },
  {
    "id": "trexall-15",
    "name": "Trexall",
    "generic": "Methotrexate",
    "form": "Tablet",
    "strength": "15 mg",
    "category": "Immunology",
    "prescription_required": true,
    "base_price": 110.0,
    "description": "Disease-modifying antirheumatic drug (DMARD) taken ONCE WEEKLY for severe rheumatoid arthritis and psoriasis.",
    "uses": [
      "Severe Rheumatoid Arthritis",
      "Psoriasis and Psoriatic Arthritis"
    ],
    "dosage": "Taken strictly ONCE PER WEEK on the same designated day. Folic acid given on off-days.",
    "side_effects": [
      "Hepatotoxicity",
      "Stomatitis",
      "Pneumonitis"
    ],
    "storage": "Store at 20\u00b0C to 25\u00b0C.",
    "popular": true
  },
  {
    "id": "omnacortil-20",
    "name": "Omnacortil",
    "generic": "Prednisolone",
    "form": "Tablet",
    "strength": "20 mg",
    "category": "Immunology",
    "prescription_required": true,
    "base_price": 45.0,
    "description": "Systemic corticosteroid providing potent anti-inflammatory and immunosuppressive activity across acute inflammatory disorders.",
    "uses": [
      "Severe asthma flare-ups",
      "Autoimmune disorders",
      "Allergic reactions",
      "Bell's Palsy"
    ],
    "dosage": "Take in the morning with breakfast to mimic physiological cortisol rhythm. Taper slowly.",
    "side_effects": [
      "Weight gain & moon face",
      "Hyperglycemia",
      "Insomnia"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "entresto-100",
    "name": "Entresto",
    "generic": "Sacubitril and Valsartan",
    "form": "Tablet",
    "strength": "49 mg / 51 mg (100 mg)",
    "category": "Cardiac",
    "prescription_required": true,
    "base_price": 980.0,
    "description": "First-in-class Angiotensin Receptor-Neprilysin Inhibitor (ARNI) reducing hospitalization and mortality in heart failure.",
    "uses": [
      "Chronic Heart Failure with reduced ejection fraction (HFrEF)"
    ],
    "dosage": "1 tablet twice daily as prescribed. Monitor potassium and blood pressure.",
    "side_effects": [
      "Hypotension",
      "Hyperkalemia",
      "Cough"
    ],
    "storage": "Store below 25\u00b0C in moisture-proof pack.",
    "popular": true
  },
  {
    "id": "eliquis-5",
    "name": "Eliquis",
    "generic": "Apixaban",
    "form": "Tablet",
    "strength": "5 mg",
    "category": "Cardiac",
    "prescription_required": true,
    "base_price": 740.0,
    "description": "Direct oral anticoagulant (DOAC) Factor Xa inhibitor preventing stroke in non-valvular atrial fibrillation.",
    "uses": [
      "Stroke prevention in Atrial Fibrillation",
      "DVT & Pulmonary Embolism treatment"
    ],
    "dosage": "5 mg twice daily with or without food.",
    "side_effects": [
      "Bleeding risk",
      "Bruising",
      "Nosebleeds"
    ],
    "storage": "Store at 20\u00b0C to 25\u00b0C.",
    "popular": true
  },
  {
    "id": "xarelto-20",
    "name": "Xarelto",
    "generic": "Rivaroxaban",
    "form": "Tablet",
    "strength": "20 mg",
    "category": "Cardiac",
    "prescription_required": true,
    "base_price": 820.0,
    "description": "Once-daily direct Factor Xa inhibitor anticoagulant for stroke prophylaxis and treatment of deep vein thrombosis.",
    "uses": [
      "Atrial Fibrillation stroke prevention",
      "Deep Vein Thrombosis (DVT) & PE"
    ],
    "dosage": "Take 20 mg once daily with the evening meal for optimal absorption.",
    "side_effects": [
      "Bleeding complications",
      "Mild anemia"
    ],
    "storage": "Store below 30\u00b0C.",
    "popular": true
  },
  {
    "id": "brilinta-90",
    "name": "Brilinta",
    "generic": "Ticagrelor",
    "form": "Tablet",
    "strength": "90 mg",
    "category": "Cardiac",
    "prescription_required": true,
    "base_price": 680.0,
    "description": "Direct-acting reversible P2Y12 platelet inhibitor for acute coronary syndrome and post-coronary stent thrombosis prevention.",
    "uses": [
      "Acute Coronary Syndrome (ACS)",
      "Post-PCI stent thrombosis prevention"
    ],
    "dosage": "90 mg twice daily with low-dose aspirin.",
    "side_effects": [
      "Dyspnea (shortness of breath)",
      "Bleeding",
      "Mild hyperuricemia"
    ],
    "storage": "Store below 30\u00b0C.",
    "popular": true
  },
  {
    "id": "telma-40",
    "name": "Telma 40",
    "generic": "Telmisartan",
    "form": "Tablet",
    "strength": "40 mg",
    "category": "Cardiac",
    "prescription_required": true,
    "base_price": 128.0,
    "description": "Long-acting angiotensin II receptor blocker (ARB) providing smooth 24-hour blood pressure control.",
    "uses": [
      "Hypertension (High Blood Pressure)",
      "Cardiovascular risk reduction in diabetic patients"
    ],
    "dosage": "Take 1 tablet once daily in the morning with water.",
    "side_effects": [
      "Mild postural dizziness",
      "Sinusitis",
      "Back pain"
    ],
    "storage": "Store below 30\u00b0C in blister strip.",
    "popular": true
  },
  {
    "id": "amlong-5",
    "name": "Amlong 5",
    "generic": "Amlodipine Besylate",
    "form": "Tablet",
    "strength": "5 mg",
    "category": "Cardiac",
    "prescription_required": true,
    "base_price": 64.0,
    "description": "Dihydropyridine calcium channel blocker that dilates coronary and peripheral arteries to lower blood pressure.",
    "uses": [
      "Essential Hypertension",
      "Chronic Stable Angina"
    ],
    "dosage": "Take 1 tablet once daily with or without food.",
    "side_effects": [
      "Peripheral ankle edema",
      "Flushing",
      "Headache"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "betaloc-50",
    "name": "Betaloc 50",
    "generic": "Metoprolol Succinate ER",
    "form": "Tablet",
    "strength": "50 mg",
    "category": "Cardiac",
    "prescription_required": true,
    "base_price": 95.0,
    "description": "Cardioselective beta1-blocker extended-release formulation for hypertension, angina, and heart failure survival.",
    "uses": [
      "High Blood Pressure",
      "Angina Pectoris",
      "Heart Failure stabilization"
    ],
    "dosage": "Take 1 tablet once daily in the morning with water. Do not crush.",
    "side_effects": [
      "Bradycardia (slow heart rate)",
      "Fatigue",
      "Dizziness"
    ],
    "storage": "Store below 30\u00b0C.",
    "popular": true
  },
  {
    "id": "rosuvas-20",
    "name": "Rosuvas 20",
    "generic": "Rosuvastatin Calcium",
    "form": "Tablet",
    "strength": "20 mg",
    "category": "Cardiac",
    "prescription_required": true,
    "base_price": 280.0,
    "description": "High-potency statin that dramatically lowers LDL-C ('bad cholesterol') and stabilizes atherosclerotic vascular plaques.",
    "uses": [
      "Severe Hypercholesterolemia",
      "Coronary Artery Disease risk reduction"
    ],
    "dosage": "Take 1 tablet once daily at bedtime with water.",
    "side_effects": [
      "Myalgia (muscle aches)",
      "Headache",
      "Abdominal pain"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "ecosprin-75",
    "name": "Ecosprin 75",
    "generic": "Aspirin Gastro-resistant",
    "form": "Tablet",
    "strength": "75 mg",
    "category": "Cardiac",
    "prescription_required": true,
    "base_price": 9.5,
    "description": "Low-dose enteric-coated antiplatelet medicine preventing heart attack and secondary ischemic stroke.",
    "uses": [
      "Myocardial infarction prevention",
      "Secondary ischemic stroke prevention",
      "Post-angioplasty"
    ],
    "dosage": "Take 1 tablet once daily with water after meals. Swallow whole.",
    "side_effects": [
      "Gastric irritation",
      "Increased bleeding tendency"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "ozempic-1mg",
    "name": "Ozempic Pen",
    "generic": "Semaglutide",
    "form": "Injection",
    "strength": "1 mg (2 mg / 1.5 mL pen)",
    "category": "Diabetes",
    "prescription_required": true,
    "base_price": 4200.0,
    "description": "Once-weekly GLP-1 receptor agonist stimulating glucose-dependent insulin secretion and lowering cardiovascular risk.",
    "uses": [
      "Type 2 Diabetes Mellitus glycemic control",
      "MACE cardiovascular event risk reduction"
    ],
    "dosage": "Inject subcutaneously once weekly in abdomen or thigh on the same day each week.",
    "side_effects": [
      "Nausea",
      "Decreased appetite",
      "Constipation or diarrhea"
    ],
    "storage": "Unopened pens refrigerated at 2\u00b0C to 8\u00b0C. In-use pens last 56 days below 30\u00b0C.",
    "popular": true
  },
  {
    "id": "mounjaro-5mg",
    "name": "Mounjaro Pen",
    "generic": "Tirzepatide",
    "form": "Injection",
    "strength": "5 mg / 0.5 mL",
    "category": "Diabetes",
    "prescription_required": true,
    "base_price": 5800.0,
    "description": "Dual GIP and GLP-1 receptor agonist delivering substantial HbA1c reduction and weight loss.",
    "uses": [
      "Type 2 Diabetes Mellitus advanced control",
      "Metabolic weight management"
    ],
    "dosage": "Inject subcutaneously once weekly without regard to meals.",
    "side_effects": [
      "Nausea",
      "Diarrhea",
      "Vomiting"
    ],
    "storage": "Store in refrigerator between 2\u00b0C and 8\u00b0C. Protect from light.",
    "popular": true
  },
  {
    "id": "jardiance-25",
    "name": "Jardiance",
    "generic": "Empagliflozin",
    "form": "Tablet",
    "strength": "25 mg",
    "category": "Diabetes",
    "prescription_required": true,
    "base_price": 680.0,
    "description": "SGLT2 inhibitor preventing renal glucose reabsorption while delivering cardio-renal protection.",
    "uses": [
      "Type 2 Diabetes Mellitus",
      "Heart Failure (HFrEF/HFpEF)",
      "Chronic Kidney Disease"
    ],
    "dosage": "Take 1 tablet once daily in the morning with water.",
    "side_effects": [
      "Genital mycotic infections",
      "Urinary tract infections",
      "Mild volume depletion"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "glycomet-gp2",
    "name": "Glycomet-GP 2",
    "generic": "Metformin and Glimepiride",
    "form": "Tablet",
    "strength": "500 mg / 2 mg",
    "category": "Diabetes",
    "prescription_required": true,
    "base_price": 88.0,
    "description": "Dual-action oral antidiabetic combining an insulin sensitizer (metformin) and an insulin secretagogue (glimepiride).",
    "uses": [
      "Type 2 Diabetes Mellitus dual therapy"
    ],
    "dosage": "Take 1 tablet with or immediately after breakfast with water.",
    "side_effects": [
      "Hypoglycemia if meals delayed",
      "Mild GI upset",
      "Metallic taste"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "lantus-solostar",
    "name": "Lantus Solostar",
    "generic": "Insulin Glargine",
    "form": "Injection",
    "strength": "100 IU / mL (3 mL pen)",
    "category": "Diabetes",
    "prescription_required": true,
    "base_price": 680.0,
    "description": "24-hour peakless basal insulin analogue providing smooth background glycemic stabilization.",
    "uses": [
      "Type 1 and Type 2 Diabetes basal insulin maintenance"
    ],
    "dosage": "Inject subcutaneously once daily at the same time each evening.",
    "side_effects": [
      "Hypoglycemia",
      "Lipodystrophy at injection site"
    ],
    "storage": "Unopened refrigerated at 2\u00b0C to 8\u00b0C. In-use kept below 30\u00b0C for 28 days.",
    "popular": true
  },
  {
    "id": "novorapid-flexpen",
    "name": "NovoRapid FlexPen",
    "generic": "Insulin Aspart",
    "form": "Injection",
    "strength": "100 IU / mL (3 mL pen)",
    "category": "Diabetes",
    "prescription_required": true,
    "base_price": 560.0,
    "description": "Rapid-acting prandial insulin analogue for immediate mealtime postprandial glucose control.",
    "uses": [
      "Mealtime postprandial glucose spikes in Diabetes"
    ],
    "dosage": "Inject subcutaneously immediately (0-10 minutes) before a meal.",
    "side_effects": [
      "Hypoglycemia if food delayed"
    ],
    "storage": "Refrigerate at 2\u00b0C to 8\u00b0C. In-use lasts 28 days at room temp.",
    "popular": true
  },
  {
    "id": "eltroxin-100",
    "name": "Eltroxin",
    "generic": "Levothyroxine Sodium",
    "form": "Tablet",
    "strength": "100 mcg",
    "category": "Endocrine",
    "prescription_required": true,
    "base_price": 165.0,
    "description": "Pure synthetic thyroxine (T4) replacement for primary and secondary hypothyroidism.",
    "uses": [
      "Hypothyroidism (Underactive thyroid)",
      "Goiter TSH suppression"
    ],
    "dosage": "Take 1 tablet once daily on empty stomach 30-45 minutes before breakfast.",
    "side_effects": [
      "Palpitations if over-replaced",
      "Weight loss",
      "Sweating"
    ],
    "storage": "Keep bottle tightly closed below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "keppra-500",
    "name": "Keppra",
    "generic": "Levetiracetam",
    "form": "Tablet",
    "strength": "500 mg",
    "category": "Neurology",
    "prescription_required": true,
    "base_price": 380.0,
    "description": "Broad-spectrum antiepileptic drug binding SV2A synaptic vesicle protein to stop seizure propagation.",
    "uses": [
      "Partial onset seizures",
      "Generalized tonic-clonic seizures",
      "Myoclonic epilepsy"
    ],
    "dosage": "Take 1 tablet twice daily with water as prescribed. Do not stop abruptly.",
    "side_effects": [
      "Somnolence",
      "Dizziness",
      "Mood irritability"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "tegretol-200",
    "name": "Tegretol",
    "generic": "Carbamazepine",
    "form": "Tablet",
    "strength": "200 mg",
    "category": "Neurology",
    "prescription_required": true,
    "base_price": 84.0,
    "description": "Sodium channel blocker for partial epilepsy and first-line treatment for excruciating Trigeminal Neuralgia.",
    "uses": [
      "Trigeminal Neuralgia facial nerve pain",
      "Epilepsy",
      "Bipolar disorder"
    ],
    "dosage": "Take 1 tablet twice daily with meals. Monitor serum electrolytes.",
    "side_effects": [
      "Drowsiness",
      "Hyponatremia",
      "Ataxia"
    ],
    "storage": "Store below 30\u00b0C in moisture-proof container.",
    "popular": true
  },
  {
    "id": "syndopa-plus",
    "name": "Syndopa Plus",
    "generic": "Levodopa and Carbidopa",
    "form": "Tablet",
    "strength": "100 mg / 25 mg",
    "category": "Neurology",
    "prescription_required": true,
    "base_price": 142.0,
    "description": "Gold-standard dopamine precursor combined with peripheral decarboxylase inhibitor for Parkinson's disease.",
    "uses": [
      "Parkinson's Disease bradykinesia, rigidity, and tremors"
    ],
    "dosage": "Take 1 tablet thrice daily 30 minutes before meals or 1 hour after meals.",
    "side_effects": [
      "Dyskinesia with long-term use",
      "Nausea",
      "Orthostatic hypotension"
    ],
    "storage": "Store below 25\u00b0C away from light.",
    "popular": true
  },
  {
    "id": "nexito-10",
    "name": "Nexito 10",
    "generic": "Escitalopram Oxalate",
    "form": "Tablet",
    "strength": "10 mg",
    "category": "Neurology",
    "prescription_required": true,
    "base_price": 115.0,
    "description": "Highly selective serotonin reuptake inhibitor (SSRI) for major depressive disorder and generalized anxiety.",
    "uses": [
      "Major Depressive Disorder",
      "Generalized Anxiety Disorder (GAD)",
      "Panic Disorder"
    ],
    "dosage": "Take 1 tablet once daily in the morning or evening with water.",
    "side_effects": [
      "Mild nausea in week 1",
      "Dry mouth",
      "Sleep changes"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "aricept-10",
    "name": "Aricept",
    "generic": "Donepezil Hydrochloride",
    "form": "Tablet",
    "strength": "10 mg",
    "category": "Neurology",
    "prescription_required": true,
    "base_price": 280.0,
    "description": "Centrally acting reversible acetylcholinesterase inhibitor improving cognition in Alzheimer's dementia.",
    "uses": [
      "Mild to moderate Alzheimer's Disease cognitive stabilization"
    ],
    "dosage": "Take 1 tablet once daily at bedtime with water.",
    "side_effects": [
      "Nausea",
      "Diarrhea",
      "Vivid dreams or insomnia"
    ],
    "storage": "Store below 30\u00b0C.",
    "popular": true
  },
  {
    "id": "rizact-10",
    "name": "Rizact 10",
    "generic": "Rizatriptan Benzoate",
    "form": "Tablet",
    "strength": "10 mg",
    "category": "Neurology",
    "prescription_required": true,
    "base_price": 140.0,
    "description": "Fast-acting 5-HT1B/1D receptor agonist for acute abortive treatment of severe migraine attacks.",
    "uses": [
      "Acute Migraine headache abortive therapy with or without aura"
    ],
    "dosage": "Take 1 tablet at the first onset of migraine. May repeat after 2 hours if headache recurs (max 30 mg/day).",
    "side_effects": [
      "Chest tightness/flushing",
      "Drowsiness",
      "Tingling sensation"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "foracort-200",
    "name": "Foracort Inhaler",
    "generic": "Budesonide and Formoterol Fumarate",
    "form": "Inhaler",
    "strength": "200 mcg / 6 mcg",
    "category": "Respiratory",
    "prescription_required": true,
    "base_price": 420.0,
    "description": "Inhaled corticosteroid + LABA combination for maintenance therapy of bronchial asthma and COPD.",
    "uses": [
      "Bronchial Asthma daily maintenance",
      "Chronic Obstructive Pulmonary Disease (COPD)"
    ],
    "dosage": "1 to 2 puffs inhaled twice daily. Always rinse mouth after inhalation.",
    "side_effects": [
      "Oral candidiasis (thrush)",
      "Hoarseness",
      "Mild throat irritation"
    ],
    "storage": "Store below 25\u00b0C away from direct sunlight.",
    "popular": true
  },
  {
    "id": "duolin-respules",
    "name": "Duolin Respules",
    "generic": "Levosalbutamol and Ipratropium",
    "form": "Syrup",
    "strength": "1.25 mg / 500 mcg",
    "category": "Respiratory",
    "prescription_required": true,
    "base_price": 28.0,
    "description": "Dual bronchodilator nebulizer solution for emergency relief of acute bronchospasm and wheezing.",
    "uses": [
      "Acute asthma exacerbation",
      "COPD breathlessness emergency nebulization"
    ],
    "dosage": "Nebulize 1 respule over 10-15 minutes via jet nebulizer machine.",
    "side_effects": [
      "Tremor",
      "Dry mouth",
      "Tachycardia"
    ],
    "storage": "Store in foil pouch below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "montair-lc",
    "name": "Montair-LC",
    "generic": "Montelukast and Levocetirizine",
    "form": "Tablet",
    "strength": "10 mg / 5 mg",
    "category": "Allergy",
    "prescription_required": true,
    "base_price": 185.0,
    "description": "Leukotriene receptor antagonist + antihistamine combination for allergic rhinitis with bronchial hyperreactivity.",
    "uses": [
      "Allergic rhinitis with cough",
      "Seasonal allergy flare-ups",
      "Asthma prophylaxis"
    ],
    "dosage": "Take 1 tablet once daily in the evening with water.",
    "side_effects": [
      "Drowsiness",
      "Fatigue",
      "Headache"
    ],
    "storage": "Store below 25\u00b0C in moisture-proof blister.",
    "popular": true
  },
  {
    "id": "asthalin-inhaler",
    "name": "Asthalin Inhaler",
    "generic": "Salbutamol (Albuterol)",
    "form": "Inhaler",
    "strength": "100 mcg per puff",
    "category": "Respiratory",
    "prescription_required": true,
    "base_price": 140.0,
    "description": "Short-acting beta2-agonist (SABA) rescue inhaler for immediate opening of constricted airways.",
    "uses": [
      "Acute Asthma attack rescue",
      "Exercise-induced bronchospasm prevention"
    ],
    "dosage": "1 to 2 puffs inhaled immediately during sudden acute shortness of breath.",
    "side_effects": [
      "Finger tremors",
      "Palpitations",
      "Transient restlessness"
    ],
    "storage": "Store canister below 30\u00b0C. Protect from freezing.",
    "popular": true
  },
  {
    "id": "azithral-500",
    "name": "Azithral 500",
    "generic": "Azithromycin",
    "form": "Tablet",
    "strength": "500 mg",
    "category": "Antibiotic",
    "prescription_required": true,
    "base_price": 118.0,
    "description": "Broad-spectrum macrolide antibiotic treating respiratory tract, sinus, throat, and skin bacterial infections.",
    "uses": [
      "Chest & throat infections",
      "Tonsillitis & Sinusitis",
      "Bronchitis",
      "Skin bacterial infections"
    ],
    "dosage": "1 tablet once daily 1 hr before or 2 hrs after food for 3-5 days.",
    "side_effects": [
      "Mild diarrhea",
      "Nausea",
      "Abdominal cramps"
    ],
    "storage": "Store in cool dry place.",
    "popular": true
  },
  {
    "id": "augmentin-625",
    "name": "Augmentin 625 Duo",
    "generic": "Amoxicillin and Clavulanate",
    "form": "Tablet",
    "strength": "625 mg",
    "category": "Antibiotic",
    "prescription_required": true,
    "base_price": 210.0,
    "description": "Beta-lactam antibiotic with clavulanate to overcome bacterial beta-lactamase resistance.",
    "uses": [
      "Dental abscesses",
      "Severe bronchitis & pneumonia",
      "Ear and sinus infections",
      "UTI"
    ],
    "dosage": "1 tablet twice daily at the start of a meal. Finish the complete course.",
    "side_effects": [
      "Diarrhea",
      "Nausea",
      "Mild rash"
    ],
    "storage": "Store in moisture-tight pack below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "monocef-1g",
    "name": "Monocef 1g",
    "generic": "Ceftriaxone Sodium",
    "form": "Injection",
    "strength": "1000 mg",
    "category": "Antibiotic",
    "prescription_required": true,
    "base_price": 75.0,
    "description": "Third-generation cephalosporin IV/IM antibiotic widely used for typhoid fever, meningitis, and severe sepsis.",
    "uses": [
      "Enteric Typhoid fever",
      "Bacterial Meningitis",
      "Severe community pneumonia & sepsis"
    ],
    "dosage": "1 to 2 g daily given IV or deep IM under clinical supervision.",
    "side_effects": [
      "Injection site pain",
      "Diarrhea",
      "Hypersensitivity rash"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "cifran-500",
    "name": "Cifran 500",
    "generic": "Ciprofloxacin Hydrochloride",
    "form": "Tablet",
    "strength": "500 mg",
    "category": "Antibiotic",
    "prescription_required": true,
    "base_price": 48.0,
    "description": "Fluoroquinolone antibiotic targeting bacterial DNA gyrase for urinary, bone, and gastrointestinal infections.",
    "uses": [
      "Complicated Urinary Tract Infections (UTI)",
      "Infectious diarrhea",
      "Bone & joint infections"
    ],
    "dosage": "1 tablet twice daily with plenty of water. Avoid antacids/calcium within 2 hours.",
    "side_effects": [
      "Nausea",
      "Tendon pain/tendonitis risk",
      "Mild dizziness"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "doxicip-100",
    "name": "Doxicip",
    "generic": "Doxycycline",
    "form": "Capsule",
    "strength": "100 mg",
    "category": "Antibiotic",
    "prescription_required": true,
    "base_price": 62.0,
    "description": "Broad-spectrum tetracycline antibiotic for acne vulgaris, rickettsial tick typhus, and respiratory infections.",
    "uses": [
      "Severe cystic acne",
      "Scrub typhus and rickettsial fevers",
      "Chlamydia & pelvic infections"
    ],
    "dosage": "Take with a full glass of water and sit upright for 30 minutes to prevent esophageal irritation.",
    "side_effects": [
      "Photosensitivity sunburn",
      "Gastric discomfort"
    ],
    "storage": "Protect from direct light and moisture.",
    "popular": true
  },
  {
    "id": "diflucan-150",
    "name": "Diflucan",
    "generic": "Fluconazole",
    "form": "Tablet",
    "strength": "150 mg",
    "category": "Antibiotic",
    "prescription_required": true,
    "base_price": 38.0,
    "description": "Synthetic triazole antifungal that inhibits fungal ergosterol synthesis for candidiasis and fungal infections.",
    "uses": [
      "Vaginal candidiasis (yeast infection)",
      "Oral thrush",
      "Cryptococcal meningitis maintenance"
    ],
    "dosage": "Often taken as a single 150 mg oral dose for vaginal candidiasis with water.",
    "side_effects": [
      "Headache",
      "Abdominal discomfort",
      "Nausea"
    ],
    "storage": "Store below 30\u00b0C.",
    "popular": true
  },
  {
    "id": "meronem-1g",
    "name": "Meronem",
    "generic": "Meropenem",
    "form": "Injection",
    "strength": "1000 mg",
    "category": "Antibiotic",
    "prescription_required": true,
    "base_price": 1450.0,
    "description": "Ultra-broad spectrum carbapenem antibiotic for severe life-threatening ICU hospital infections.",
    "uses": [
      "Intra-abdominal sepsis",
      "Nosocomial pneumonia",
      "Neutropenic fever in chemotherapy"
    ],
    "dosage": "1 g IV infusion every 8 hours in hospital setting.",
    "side_effects": [
      "Diarrhea",
      "Thrombophlebitis",
      "Seizure threshold lowering"
    ],
    "storage": "Store below 30\u00b0C.",
    "popular": true
  },
  {
    "id": "pan-40",
    "name": "Pan 40",
    "generic": "Pantoprazole",
    "form": "Tablet",
    "strength": "40 mg",
    "category": "Digestive",
    "prescription_required": true,
    "base_price": 155.0,
    "description": "Proton pump inhibitor (PPI) reducing stomach acid for GERD, gastritis, and peptic ulcers.",
    "uses": [
      "Acid reflux & heartburn",
      "Gastric and duodenal ulcers",
      "NSAID stomach protection"
    ],
    "dosage": "1 tablet in morning 30 minutes before breakfast with water.",
    "side_effects": [
      "Headache",
      "Mild flatulence",
      "Dry mouth"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "omez-20",
    "name": "Omez",
    "generic": "Omeprazole",
    "form": "Capsule",
    "strength": "20 mg",
    "category": "Digestive",
    "prescription_required": false,
    "base_price": 62.0,
    "description": "Fast-acting enteric-coated proton pump inhibitor for hyperacidity, sour burping, and stomach burning.",
    "uses": [
      "Acid indigestion & heartburn",
      "Gastritis",
      "Zollinger-Ellison syndrome"
    ],
    "dosage": "1 capsule once daily before morning meal. Swallow whole.",
    "side_effects": [
      "Mild headache",
      "Diarrhea or constipation"
    ],
    "storage": "Store below 25\u00b0C in moisture-proof pack.",
    "popular": true
  },
  {
    "id": "ondem-4",
    "name": "Ondem 4",
    "generic": "Ondansetron",
    "form": "Tablet",
    "strength": "4 mg",
    "category": "Digestive",
    "prescription_required": true,
    "base_price": 58.0,
    "description": "Serotonin 5-HT3 receptor antagonist that rapidly terminates nausea and vomiting.",
    "uses": [
      "Nausea and vomiting prevention",
      "Gastroenteritis emesis",
      "Post-operative nausea"
    ],
    "dosage": "1 tablet 30 minutes before meals as needed.",
    "side_effects": [
      "Mild headache",
      "Constipation",
      "Warm sensation"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "udiliv-300",
    "name": "Udiliv 300",
    "generic": "Ursodeoxycholic Acid",
    "form": "Tablet",
    "strength": "300 mg",
    "category": "Digestive",
    "prescription_required": true,
    "base_price": 420.0,
    "description": "Naturally occurring hydrophilic bile acid that dissolves cholesterol gallstones and treats cholestatic liver disease.",
    "uses": [
      "Cholesterol gallstone dissolution",
      "Primary Biliary Cholangitis (PBC)",
      "Non-alcoholic fatty liver disease"
    ],
    "dosage": "10 to 15 mg/kg daily divided with meals and milk.",
    "side_effects": [
      "Pasty stools / mild diarrhea",
      "Nausea"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "cremaffin-syrup",
    "name": "Cremaffin Plus",
    "generic": "Liquid Paraffin and Milk of Magnesia",
    "form": "Syrup",
    "strength": "225 mL",
    "category": "Digestive",
    "prescription_required": false,
    "base_price": 185.0,
    "description": "Gentle osmotic laxative and stool softener emulsion for relief of chronic constipation without straining.",
    "uses": [
      "Chronic constipation relief",
      "Post-operative bowel easing",
      "Piles & fissure stool softening"
    ],
    "dosage": "1 to 2 tablespoons (15-30 mL) at bedtime followed by a glass of water.",
    "side_effects": [
      "Mild abdominal cramps if taken in excess"
    ],
    "storage": "Keep bottle tightly closed. Shake well before use.",
    "popular": true
  },
  {
    "id": "electral-powder",
    "name": "Electral Powder",
    "generic": "Oral Rehydration Salts (WHO)",
    "form": "Syrup",
    "strength": "21.8 g sachet",
    "category": "Digestive",
    "prescription_required": false,
    "base_price": 22.0,
    "description": "WHO-standard electrolyte replacement formula preventing life-threatening dehydration from diarrhea.",
    "uses": [
      "Acute diarrhea dehydration",
      "Heat exhaustion rehydration",
      "Electrolyte restoration"
    ],
    "dosage": "Dissolve entire 21.8 g sachet in exactly 1 liter of clean drinking water.",
    "side_effects": [
      "None when diluted correctly in 1 liter water"
    ],
    "storage": "Keep in dry place. Use reconstituted liquid within 24 hours.",
    "popular": true
  },
  {
    "id": "dolo-650",
    "name": "Dolo 650",
    "generic": "Paracetamol",
    "form": "Tablet",
    "strength": "650 mg",
    "category": "Pain relief",
    "prescription_required": false,
    "base_price": 35.0,
    "description": "Antipyretic and analgesic medication used widely for fast relief from high fever, body ache, and headache.",
    "uses": [
      "Fever reduction",
      "Headache & migraine relief",
      "Muscle & joint aches"
    ],
    "dosage": "1 tablet every 6 to 8 hours as needed. Do not exceed 4 tablets in 24 hours.",
    "side_effects": [
      "Mild nausea (rare)"
    ],
    "storage": "Store below 25\u00b0C away from direct sunlight.",
    "popular": true
  },
  {
    "id": "combiflam",
    "name": "Combiflam",
    "generic": "Ibuprofen and Paracetamol",
    "form": "Tablet",
    "strength": "400 mg / 325 mg",
    "category": "Pain relief",
    "prescription_required": false,
    "base_price": 42.0,
    "description": "Dual-action anti-inflammatory and painkiller for toothache, severe headache, and inflammatory body fever.",
    "uses": [
      "Toothache & dental pain",
      "Fever with severe body chills",
      "Period cramps"
    ],
    "dosage": "1 tablet after meals with water. Do not take on empty stomach.",
    "side_effects": [
      "Heartburn",
      "Stomach upset"
    ],
    "storage": "Protect from moisture.",
    "popular": true
  },
  {
    "id": "meftal-spas",
    "name": "Meftal-Spas",
    "generic": "Mefenamic Acid and Dicyclomine",
    "form": "Tablet",
    "strength": "250 mg / 10 mg",
    "category": "Pain relief",
    "prescription_required": true,
    "base_price": 54.0,
    "description": "Targeted antispasmodic and analgesic for menstrual dysmenorrhea cramps and intestinal colic pain.",
    "uses": [
      "Menstrual period cramps",
      "Intestinal and ureteric colic pain"
    ],
    "dosage": "1 tablet after meals as needed. Max 3 tablets daily.",
    "side_effects": [
      "Dry mouth",
      "Mild dizziness",
      "Nausea"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "volini-gel",
    "name": "Volini Pain Relief Gel",
    "generic": "Diclofenac Diethylamine",
    "form": "Gel",
    "strength": "30 g",
    "category": "Pain relief",
    "prescription_required": false,
    "base_price": 145.0,
    "description": "Deep-penetrating topical anti-inflammatory gel for muscle sprains, lower backache, and stiff joints.",
    "uses": [
      "Sprains and muscle strains",
      "Lower back pain",
      "Arthritic joint stiffness"
    ],
    "dosage": "Apply gently 3-4 times daily over affected area. Do not rub vigorously.",
    "side_effects": [
      "Mild skin redness at application site"
    ],
    "storage": "Keep tube tightly closed.",
    "popular": true
  },
  {
    "id": "cetirizine-10",
    "name": "Cetirizine 10",
    "generic": "Cetirizine Hydrochloride",
    "form": "Tablet",
    "strength": "10 mg",
    "category": "Allergy",
    "prescription_required": false,
    "base_price": 22.0,
    "description": "Antihistamine providing fast relief from sneezing, runny nose, itchy hives, and pollen allergies.",
    "uses": [
      "Allergic rhinitis (hay fever)",
      "Itchy watery eyes & sneezing",
      "Urticaria skin hives"
    ],
    "dosage": "1 tablet once daily in the evening with water.",
    "side_effects": [
      "Mild drowsiness",
      "Dry mouth",
      "Fatigue"
    ],
    "storage": "Store at room temperature 15\u00b0C to 30\u00b0C.",
    "popular": true
  },
  {
    "id": "allegra-120",
    "name": "Allegra 120",
    "generic": "Fexofenadine Hydrochloride",
    "form": "Tablet",
    "strength": "120 mg",
    "category": "Allergy",
    "prescription_required": false,
    "base_price": 198.0,
    "description": "Non-sedating antihistamine providing 24-hour relief from allergies without impairing alertness.",
    "uses": [
      "Seasonal allergies & hay fever",
      "Skin itching & wheals"
    ],
    "dosage": "1 tablet once daily with water. Avoid fruit juice.",
    "side_effects": [
      "Mild headache",
      "Transient dizziness"
    ],
    "storage": "Store between 20\u00b0C and 25\u00b0C.",
    "popular": true
  },
  {
    "id": "shelcal-500",
    "name": "Shelcal 500",
    "generic": "Calcium with Vitamin D3",
    "form": "Tablet",
    "strength": "500 mg / 250 IU",
    "category": "Nutritional",
    "prescription_required": false,
    "base_price": 132.0,
    "description": "High-absorption elemental calcium with Vitamin D3 to strengthen bone density and prevent osteoporosis.",
    "uses": [
      "Osteoporosis prevention",
      "Calcium deficiency in pregnancy",
      "Bone fracture recovery"
    ],
    "dosage": "1 tablet daily after meals with water.",
    "side_effects": [
      "Mild constipation",
      "Bloating"
    ],
    "storage": "Store in cool dry place.",
    "popular": true
  },
  {
    "id": "neurobion-forte",
    "name": "Neurobion Forte",
    "generic": "Vitamin B-Complex with B12",
    "form": "Tablet",
    "strength": "B1, B6, B12 Therapeutic",
    "category": "Nutritional",
    "prescription_required": false,
    "base_price": 42.0,
    "description": "Therapeutic neurotropic B-vitamins that repair damaged nerve sheaths and relieve tingling and numbness.",
    "uses": [
      "Diabetic peripheral neuropathy",
      "Numbness and tingling in hands/feet",
      "Vitamin B12 deficiency"
    ],
    "dosage": "1 tablet once daily after lunch or dinner.",
    "side_effects": [
      "Mild stomach upset (rare)"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "becosules-capsules",
    "name": "Becosules",
    "generic": "Vitamin B-Complex with Vitamin C",
    "form": "Capsule",
    "strength": "B-Complex + Vit C 150 mg",
    "category": "Nutritional",
    "prescription_required": false,
    "base_price": 52.0,
    "description": "Classic therapeutic multivitamin capsule for rapid recovery from mouth ulcers, fatigue, and tissue repair.",
    "uses": [
      "Painful mouth ulcers (aphthous stomatitis)",
      "Post-antibiotic gut recovery",
      "General fatigue"
    ],
    "dosage": "1 capsule daily after a meal with water.",
    "side_effects": [
      "Bright yellow urine discoloration (harmless riboflavin excretion)"
    ],
    "storage": "Store below 25\u00b0C in moisture-proof container.",
    "popular": true
  },
  {
    "id": "limcee-500",
    "name": "Limcee 500",
    "generic": "Vitamin C (Ascorbic Acid)",
    "form": "Tablet",
    "strength": "500 mg Chewable",
    "category": "Nutritional",
    "prescription_required": false,
    "base_price": 28.0,
    "description": "Chewable orange-flavored Vitamin C antioxidant supporting collagen synthesis, wound healing, and immune defense.",
    "uses": [
      "Immune system support",
      "Wound healing & skin health",
      "Scurvy and Vitamin C deficiency"
    ],
    "dosage": "Chew 1 tablet daily slowly in mouth.",
    "side_effects": [
      "Mild heartburn if chewed on completely empty stomach"
    ],
    "storage": "Store in dry place below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "orofer-xt",
    "name": "Orofer-XT",
    "generic": "Ferrous Ascorbate and Folic Acid",
    "form": "Tablet",
    "strength": "100 mg / 1.5 mg",
    "category": "Nutritional",
    "prescription_required": false,
    "base_price": 185.0,
    "description": "High-absorption synthetic iron ascorbate with folic acid for rapid treatment of iron-deficiency anemia.",
    "uses": [
      "Iron deficiency anemia",
      "Pregnancy & lactation iron supplementation",
      "Chronic fatigue anemia"
    ],
    "dosage": "1 tablet once daily with water. Do not take with tea, coffee, or milk.",
    "side_effects": [
      "Dark colored stools (normal)",
      "Mild constipation"
    ],
    "storage": "Protect from moisture and heat.",
    "popular": true
  },
  {
    "id": "crocin-650",
    "name": "Crocin 650 Advance",
    "generic": "Paracetamol (Fast Release)",
    "form": "Tablet",
    "strength": "650 mg",
    "category": "Pain relief",
    "prescription_required": false,
    "base_price": 32.0,
    "description": "Fast-acting Optizorb formulation paracetamol providing prompt antipyretic and analgesic action for fever, cold symptoms, and pain.",
    "uses": [
      "High fever reduction",
      "Headaches & migraines",
      "Body aches",
      "Post-vaccination pain"
    ],
    "dosage": "1 tablet every 4 to 6 hours as needed. Maximum 4 tablets in 24 hours.",
    "side_effects": [
      "Rarely nausea or mild allergic skin rash"
    ],
    "storage": "Store below 30\u00b0C in a dry place away from direct moisture.",
    "popular": true
  },
  {
    "id": "calpol-500",
    "name": "Calpol 500",
    "generic": "Paracetamol",
    "form": "Tablet",
    "strength": "500 mg",
    "category": "Pain relief",
    "prescription_required": false,
    "base_price": 20.0,
    "description": "Gentle on stomach paracetamol analgesic and antipyretic suitable for daily fever and mild aches.",
    "uses": [
      "Mild to moderate fever",
      "Headache & toothache",
      "Sore throat pain",
      "Muscular soreness"
    ],
    "dosage": "1 to 2 tablets every 4 to 6 hours with a glass of water.",
    "side_effects": [
      "None when taken within recommended dosage limits"
    ],
    "storage": "Store below 25\u00b0C away from heat.",
    "popular": true
  },
  {
    "id": "disprin",
    "name": "Disprin Regular",
    "generic": "Aspirin (Soluble)",
    "form": "Tablet",
    "strength": "350 mg",
    "category": "Pain relief",
    "prescription_required": false,
    "base_price": 14.0,
    "description": "Effervescent soluble aspirin that dissolves quickly in water for fast-absorbing relief from tension headaches, toothache, and fever.",
    "uses": [
      "Tension headaches",
      "Toothaches",
      "Period pain",
      "Fever accompanied by cold"
    ],
    "dosage": "Dissolve 1 to 2 tablets in half a glass of water before drinking. Take after food.",
    "side_effects": [
      "Mild gastric acidity or heartburn",
      "Increased bleeding tendency"
    ],
    "storage": "Store in a dry location. Protect from air and humidity.",
    "popular": true
  },
  {
    "id": "saridon",
    "name": "Saridon",
    "generic": "Paracetamol, Propyphenazone and Caffeine",
    "form": "Tablet",
    "strength": "250 mg / 150 mg / 50 mg",
    "category": "Pain relief",
    "prescription_required": false,
    "base_price": 46.0,
    "description": "Triple-action analgesic combination designed specifically for fast relief from severe headache, migraine, toothache, and backache.",
    "uses": [
      "Severe headache & migraine",
      "Dental tooth pain",
      "Backache & joint pain"
    ],
    "dosage": "Take 1 tablet with a glass of water. Do not take more than 3 tablets in 24 hours.",
    "side_effects": [
      "Mild nervousness or insomnia if taken near bedtime (due to caffeine)"
    ],
    "storage": "Store in cool dry place below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "voveran-50",
    "name": "Voveran 50",
    "generic": "Diclofenac Sodium",
    "form": "Tablet",
    "strength": "50 mg",
    "category": "Pain relief",
    "prescription_required": true,
    "base_price": 95.0,
    "description": "NSAID non-steroidal anti-inflammatory tablet for acute inflammatory pain, arthritis, sprains, and post-operative pain.",
    "uses": [
      "Osteoarthritis & rheumatoid arthritis",
      "Ankylosing spondylitis",
      "Acute musculoskeletal injuries",
      "Post-dental surgery pain"
    ],
    "dosage": "Take 1 tablet 2 to 3 times daily strictly after meals with water.",
    "side_effects": [
      "Gastric irritation or nausea",
      "Dizziness",
      "Acid reflux"
    ],
    "storage": "Store protected from heat and moisture.",
    "popular": true
  },
  {
    "id": "zerodol-p",
    "name": "Zerodol-P",
    "generic": "Aceclofenac and Paracetamol",
    "form": "Tablet",
    "strength": "100 mg / 325 mg",
    "category": "Pain relief",
    "prescription_required": true,
    "base_price": 68.0,
    "description": "Synergistic combination of aceclofenac and paracetamol providing potent relief from inflammation, swelling, and musculoskeletal pain.",
    "uses": [
      "Joint pain & stiffness",
      "Backache & cervical spondylitis",
      "Post-traumatic swelling",
      "Dental pain"
    ],
    "dosage": "1 tablet twice daily after meals (morning and evening).",
    "side_effects": [
      "Mild epigastric discomfort",
      "Nausea",
      "Drowsiness"
    ],
    "storage": "Store in a cool dry place.",
    "popular": true
  },
  {
    "id": "zerodol-sp",
    "name": "Zerodol-SP",
    "generic": "Aceclofenac, Paracetamol and Serratiopeptidase",
    "form": "Tablet",
    "strength": "100 mg / 325 mg / 15 mg",
    "category": "Pain relief",
    "prescription_required": true,
    "base_price": 125.0,
    "description": "Triple-action anti-inflammatory tablet featuring proteolytic serratiopeptidase to break down inflammatory exudates and accelerate healing.",
    "uses": [
      "Severe soft tissue swelling",
      "Bone fracture and trauma pain",
      "Post-surgical inflammation",
      "Sports injuries"
    ],
    "dosage": "1 tablet twice daily strictly after meals.",
    "side_effects": [
      "Nausea",
      "Mild stomach pain",
      "Diarrhea"
    ],
    "storage": "Store in original strip below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "sinarest-tablet",
    "name": "Sinarest New Tablet",
    "generic": "Paracetamol, Phenylephrine, Chlorpheniramine & Sodium Citrate",
    "form": "Tablet",
    "strength": "Cold & Flu Formula",
    "category": "Cold & flu",
    "prescription_required": false,
    "base_price": 60.0,
    "description": "Comprehensive cold relief tablet combining antipyretic, decongestant, and antihistamine agents to clear blocked nose, sinuses, and fever.",
    "uses": [
      "Common cold & seasonal flu",
      "Nasal & sinus congestion",
      "Runny nose and sneezing",
      "Headache and body ache"
    ],
    "dosage": "1 tablet every 8 hours with water. Take after food.",
    "side_effects": [
      "Mild sedation or sleepiness",
      "Dry mouth"
    ],
    "storage": "Store below 25\u00b0C away from humidity.",
    "popular": true
  },
  {
    "id": "cheston-cold",
    "name": "Cheston Cold Tablet",
    "generic": "Cetirizine, Paracetamol and Phenylephrine",
    "form": "Tablet",
    "strength": "5 mg / 325 mg / 10 mg",
    "category": "Cold & flu",
    "prescription_required": false,
    "base_price": 52.0,
    "description": "Multi-symptom cold medication that relieves nasal congestion, watery eyes, sneezing, fever, and headache.",
    "uses": [
      "Allergic cold & flu symptoms",
      "Nasal blockage",
      "Watery eyes & runny nose",
      "Fever and body aches"
    ],
    "dosage": "Take 1 tablet twice daily after food.",
    "side_effects": [
      "Mild drowsiness",
      "Dry mouth"
    ],
    "storage": "Store in cool, dry place.",
    "popular": true
  },
  {
    "id": "otrivin-spray",
    "name": "Otrivin Adult Nasal Spray",
    "generic": "Xylometazoline Hydrochloride",
    "form": "Syrup",
    "strength": "0.1% w/v (10 mL)",
    "category": "Cold & flu",
    "prescription_required": false,
    "base_price": 115.0,
    "description": "Fast-acting nasal decongestant spray that opens blocked nasal passages within 2 minutes and provides up to 10 hours of clear breathing.",
    "uses": [
      "Nasal congestion due to common cold",
      "Hay fever & allergic rhinitis",
      "Sinusitis congestion relief"
    ],
    "dosage": "1 spray into each nostril 2 to 3 times daily. Do not use for more than 7 consecutive days.",
    "side_effects": [
      "Transient nasal stinging or dryness"
    ],
    "storage": "Store below 30\u00b0C. Do not freeze.",
    "popular": true
  },
  {
    "id": "benadryl-syrup",
    "name": "Benadryl Cough Syrup",
    "generic": "Diphenhydramine, Ammonium Chloride and Sodium Citrate",
    "form": "Syrup",
    "strength": "100 mL",
    "category": "Cold & flu",
    "prescription_required": false,
    "base_price": 138.0,
    "description": "Soothing cough relief syrup for irritating dry coughs, throat tickle, and allergic upper respiratory symptoms.",
    "uses": [
      "Dry irritating cough",
      "Throat irritation and tickle",
      "Allergic coughing spells"
    ],
    "dosage": "Adults: 5 to 10 mL every 4 hours with measuring cup. Take before bedtime.",
    "side_effects": [
      "Drowsiness",
      "Dry mouth",
      "Mild dizziness"
    ],
    "storage": "Keep bottle tightly closed below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "ascoril-d-plus",
    "name": "Ascoril-D Plus Syrup",
    "generic": "Dextromethorphan, Phenylephrine and Chlorpheniramine",
    "form": "Syrup",
    "strength": "100 mL Sugar-Free",
    "category": "Cold & flu",
    "prescription_required": true,
    "base_price": 142.0,
    "description": "Sugar-free non-drowsy dry cough formulation that suppresses cough reflex and clears congested airways.",
    "uses": [
      "Dry unproductive cough",
      "Smoker's cough & throat tickle",
      "Nasal congestion with cough"
    ],
    "dosage": "5 mL 3 to 4 times a day after meals.",
    "side_effects": [
      "Mild nausea",
      "Dizziness"
    ],
    "storage": "Store in a cool place protected from light.",
    "popular": true
  },
  {
    "id": "grilinctus-syrup",
    "name": "Grilinctus Cough Syrup",
    "generic": "Dextromethorphan, Chlorpheniramine, Guaifenesin and Ammonium Chloride",
    "form": "Syrup",
    "strength": "100 mL",
    "category": "Cold & flu",
    "prescription_required": true,
    "base_price": 130.0,
    "description": "Well-balanced combination cough syrup that loosens phlegm, calms bronchial coughing, and soothes inflamed throat mucosa.",
    "uses": [
      "Chesty cough with mucus",
      "Productive bronchial cough",
      "Seasonal viral cough"
    ],
    "dosage": "5 mL to 10 mL 3 times daily with warm water.",
    "side_effects": [
      "Mild drowsiness",
      "Gastrointestinal discomfort"
    ],
    "storage": "Store at room temperature below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "taxim-o-200",
    "name": "Taxim-O 200",
    "generic": "Cefixime Trihydrate",
    "form": "Tablet",
    "strength": "200 mg",
    "category": "Antibiotic",
    "prescription_required": true,
    "base_price": 110.0,
    "description": "Third-generation cephalosporin oral antibiotic effective against a wide range of gram-positive and gram-negative bacterial infections.",
    "uses": [
      "Typhoid fever & enteric infections",
      "Urinary tract infections (UTI)",
      "Acute otitis media (ear infection)",
      "Tonsillitis & pharyngitis"
    ],
    "dosage": "1 tablet twice daily with food for 5 to 7 days.",
    "side_effects": [
      "Mild diarrhea or loose stools",
      "Nausea",
      "Stomach ache"
    ],
    "storage": "Store in a cool dry place away from sunlight.",
    "popular": true
  },
  {
    "id": "flagyl-400",
    "name": "Flagyl 400",
    "generic": "Metronidazole",
    "form": "Tablet",
    "strength": "400 mg",
    "category": "Antibiotic",
    "prescription_required": true,
    "base_price": 32.0,
    "description": "Potent antiprotozoal and anaerobic antibacterial agent used to treat intestinal amebiasis, dental infections, and pelvic infections.",
    "uses": [
      "Amoebic dysentery & giardiasis",
      "Dental abscesses & gum infections",
      "Intestinal bacterial infections",
      "Anaerobic infections"
    ],
    "dosage": "Take 1 tablet 3 times daily after food. Avoid all alcohol during and 48 hours after course.",
    "side_effects": [
      "Metallic taste in mouth",
      "Nausea",
      "Darkened urine (harmless)"
    ],
    "storage": "Store protected from moisture below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "norflox-tz",
    "name": "Norflox-TZ",
    "generic": "Norfloxacin and Tinidazole",
    "form": "Tablet",
    "strength": "400 mg / 600 mg",
    "category": "Antibiotic",
    "prescription_required": true,
    "base_price": 95.0,
    "description": "Dual fluoroquinolone and antiprotozoal tablet indicated for acute diarrhea, amoebiasis, and mixed bacterial gastroenteritis.",
    "uses": [
      "Acute infectious diarrhea & food poisoning",
      "Amoebic dysentery",
      "Gastroenteritis",
      "Mixed protozoal-bacterial gut infections"
    ],
    "dosage": "1 tablet twice daily after meals for 3 to 5 days with plenty of water.",
    "side_effects": [
      "Metallic taste",
      "Mild headache",
      "Nausea"
    ],
    "storage": "Store in cool dry place.",
    "popular": true
  },
  {
    "id": "pan-d",
    "name": "Pan-D Capsule",
    "generic": "Pantoprazole and Domperidone SR",
    "form": "Capsule",
    "strength": "40 mg / 30 mg SR",
    "category": "Digestive",
    "prescription_required": true,
    "base_price": 198.0,
    "description": "Sustained-release dual-action capsule combining proton pump inhibitor and prokinetic agent for severe acid reflux, nausea, and dyspepsia.",
    "uses": [
      "Gastroesophageal reflux disease (GERD)",
      "Acid reflux with nausea & fullness",
      "Gastritis & peptic ulcers",
      "Dyspepsia and bloating"
    ],
    "dosage": "Take 1 capsule once daily in the morning 30 minutes before breakfast with water.",
    "side_effects": [
      "Dry mouth",
      "Mild headache",
      "Diarrhea"
    ],
    "storage": "Store below 25\u00b0C in moisture-proof blister.",
    "popular": true
  },
  {
    "id": "digene-gel",
    "name": "Digene Antacid Gel Mint",
    "generic": "Magnesium Hydroxide, Aluminium Hydroxide & Simethicone",
    "form": "Syrup",
    "strength": "200 mL",
    "category": "Digestive",
    "prescription_required": false,
    "base_price": 140.0,
    "description": "Refreshing sugar-free mint antacid gel that provides quick neutralization of stomach acidity and relieves gas bubbles.",
    "uses": [
      "Hyperacidity & heartburn",
      "Gas, flatulence & bloating",
      "Acid indigestion",
      "Gastric discomfort after heavy meals"
    ],
    "dosage": "1 to 2 teaspoonfuls (5 to 10 mL) after meals and at bedtime. Shake well before use.",
    "side_effects": [
      "Rarely mild laxative or constipating effect depending on dose"
    ],
    "storage": "Keep bottle tightly closed in a cool place. Do not freeze.",
    "popular": true
  },
  {
    "id": "gelusil-mps",
    "name": "Gelusil MPS Liquid",
    "generic": "Aluminium Hydroxide, Dimethicone and Magnesium Hydroxide",
    "form": "Syrup",
    "strength": "200 mL",
    "category": "Digestive",
    "prescription_required": false,
    "base_price": 128.0,
    "description": "Trusted rapid-relief antacid and antiflatulent syrup that coats stomach lining and neutralizes excess hydrochloric acid.",
    "uses": [
      "Severe acidity & chest burning",
      "Stomach bloating & belching",
      "Acid reflux",
      "Gastric ulcer protection"
    ],
    "dosage": "10 mL after meals and at bedtime.",
    "side_effects": [
      "None with recommended dosage"
    ],
    "storage": "Store below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "duphalac-syrup",
    "name": "Duphalac Oral Solution",
    "generic": "Lactulose Solution",
    "form": "Syrup",
    "strength": "150 mL (3.335 g / 5 mL)",
    "category": "Digestive",
    "prescription_required": false,
    "base_price": 285.0,
    "description": "Prebiotic osmotic laxative that softens stool by drawing water into the bowel, promoting gentle and natural bowel movement.",
    "uses": [
      "Chronic and occasional constipation",
      "Hepatic encephalopathy",
      "Gentle stool softening post-surgery"
    ],
    "dosage": "15 to 30 mL daily as a single dose in the morning or divided into two doses. Drink plenty of water.",
    "side_effects": [
      "Mild flatulence or bloating initially",
      "Abdominal cramps if taken without enough water"
    ],
    "storage": "Store between 15\u00b0C and 25\u00b0C. Do not freeze.",
    "popular": true
  },
  {
    "id": "cyclopam-tablet",
    "name": "Cyclopam Tablet",
    "generic": "Dicyclomine Hydrochloride and Paracetamol",
    "form": "Tablet",
    "strength": "20 mg / 500 mg",
    "category": "Pain relief",
    "prescription_required": true,
    "base_price": 54.0,
    "description": "Antispasmodic and analgesic combination that relaxes smooth muscle spasms of the stomach, intestines, and urinary tract.",
    "uses": [
      "Severe stomach cramps and colic pain",
      "Biliary colic",
      "Spasmodic dysmenorrhea (menstrual cramps)",
      "Irritable bowel spasms"
    ],
    "dosage": "1 tablet when cramps occur, up to 2 to 3 times daily after food.",
    "side_effects": [
      "Dry mouth",
      "Blurred vision",
      "Drowsiness"
    ],
    "storage": "Store in a cool dry place.",
    "popular": true
  },
  {
    "id": "telma-h",
    "name": "Telma-H",
    "generic": "Telmisartan and Hydrochlorothiazide",
    "form": "Tablet",
    "strength": "40 mg / 12.5 mg",
    "category": "Cardiac",
    "prescription_required": true,
    "base_price": 235.0,
    "description": "Dual-action antihypertensive combining an angiotensin II receptor blocker with a thiazide diuretic for stubborn high blood pressure.",
    "uses": [
      "Essential hypertension (high blood pressure)",
      "Cardiovascular risk reduction in hypertensive patients"
    ],
    "dosage": "1 tablet once daily in the morning with or without food.",
    "side_effects": [
      "Mild dizziness on standing",
      "Electrolyte imbalance (monitor potassium/sodium)"
    ],
    "storage": "Store in original moisture-barrier blister below 30\u00b0C.",
    "popular": true
  },
  {
    "id": "aten-50",
    "name": "Aten 50",
    "generic": "Atenolol",
    "form": "Tablet",
    "strength": "50 mg",
    "category": "Cardiac",
    "prescription_required": true,
    "base_price": 48.0,
    "description": "Cardioselective beta-blocker that slows heart rate, lowers blood pressure, and reduces the heart's oxygen workload.",
    "uses": [
      "Hypertension management",
      "Angina pectoris (chest pain)",
      "Cardiac arrhythmias",
      "Post-myocardial infarction protection"
    ],
    "dosage": "1 tablet once daily with water. Do not discontinue abruptly.",
    "side_effects": [
      "Bradycardia (slow heart rate)",
      "Cold extremities",
      "Fatigue"
    ],
    "storage": "Store protected from moisture and light.",
    "popular": true
  },
  {
    "id": "galvus-met",
    "name": "Galvus Met 50/500",
    "generic": "Vildagliptin and Metformin Hydrochloride",
    "form": "Tablet",
    "strength": "50 mg / 500 mg",
    "category": "Diabetes",
    "prescription_required": true,
    "base_price": 290.0,
    "description": "Dual DPP-4 inhibitor and biguanide antidiabetic medicine that controls blood glucose without causing severe hypoglycemia.",
    "uses": [
      "Type 2 Diabetes Mellitus glycemic control",
      "Post-prandial blood sugar control"
    ],
    "dosage": "1 tablet twice daily with meals (morning and evening).",
    "side_effects": [
      "Mild nausea",
      "Headache",
      "Abdominal discomfort"
    ],
    "storage": "Store below 30\u00b0C in blister pack.",
    "popular": true
  },
  {
    "id": "januvia-100",
    "name": "Januvia 100",
    "generic": "Sitagliptin Phosphate",
    "form": "Tablet",
    "strength": "100 mg",
    "category": "Diabetes",
    "prescription_required": true,
    "base_price": 420.0,
    "description": "Once-daily dipeptidyl peptidase-4 (DPP-4) inhibitor that boosts natural incretin hormones to stimulate insulin release when blood sugar is high.",
    "uses": [
      "Type 2 Diabetes Mellitus monotherapy or add-on",
      "HbA1c reduction"
    ],
    "dosage": "1 tablet once daily with or without food.",
    "side_effects": [
      "Nasopharyngitis",
      "Mild upper respiratory tract discomfort"
    ],
    "storage": "Store between 20\u00b0C and 25\u00b0C.",
    "popular": true
  },
  {
    "id": "thyronorm-50",
    "name": "Thyronorm 50 mcg",
    "generic": "Thyroxine Sodium (Levothyroxine)",
    "form": "Tablet",
    "strength": "50 mcg",
    "category": "Endocrine",
    "prescription_required": true,
    "base_price": 140.0,
    "description": "Synthetic thyroid hormone replacement therapy providing accurate replacement of missing T4 hormone in hypothyroidism.",
    "uses": [
      "Primary & secondary hypothyroidism",
      "Thyroid goiter prevention",
      "Post-thyroidectomy hormone maintenance"
    ],
    "dosage": "1 tablet daily in the morning on an empty stomach with plain water at least 30 to 45 minutes before tea, coffee, or breakfast.",
    "side_effects": [
      "Palpitations or anxiety if dosage is too high (requires regular TSH monitoring)"
    ],
    "storage": "Store in original bottle away from heat, light, and moisture.",
    "popular": true
  },
  {
    "id": "evion-400",
    "name": "Evion 400",
    "generic": "Vitamin E (Tocopheryl Acetate)",
    "form": "Capsule",
    "strength": "400 mg",
    "category": "Nutritional",
    "prescription_required": false,
    "base_price": 42.0,
    "description": "Lipophilic antioxidant Vitamin E capsule supporting cellular health, skin elasticity, hair vitality, and nocturnal muscle cramp prevention.",
    "uses": [
      "Skin and hair nourishment",
      "Nocturnal leg cramps",
      "Antioxidant cellular protection",
      "Fatty liver adjunct therapy"
    ],
    "dosage": "1 capsule daily after a fat-containing meal.",
    "side_effects": [
      "None with recommended daily dose"
    ],
    "storage": "Store below 25\u00b0C in a dry place.",
    "popular": true
  },
  {
    "id": "supradyn-daily",
    "name": "Supradyn Daily Multivitamin",
    "generic": "Multivitamins, Minerals and Trace Elements",
    "form": "Tablet",
    "strength": "Comprehensive Formula",
    "category": "Nutritional",
    "prescription_required": false,
    "base_price": 58.0,
    "description": "Daily multivitamin tablet enriched with essential micronutrients and zinc to combat daily fatigue, boost stamina, and strengthen immunity.",
    "uses": [
      "Daily energy and stamina",
      "Immune support",
      "Nutritional deficiency prevention",
      "Recovery from illness"
    ],
    "dosage": "1 tablet once daily after breakfast or lunch with water.",
    "side_effects": [
      "Bright yellow urine (normal harmless excretion of riboflavin)"
    ],
    "storage": "Store in a cool dry place.",
    "popular": true
  },
  {
    "id": "zincovit-tablet",
    "name": "Zincovit Tablet",
    "generic": "Multivitamin, Multimineral and Grape Seed Extract",
    "form": "Tablet",
    "strength": "Zinc Fortified",
    "category": "Nutritional",
    "prescription_required": false,
    "base_price": 105.0,
    "description": "Nutritional dietary supplement packed with high-absorption zinc and natural grape seed antioxidant for recovery and immune defense.",
    "uses": [
      "Immune system enhancement",
      "Post-viral recovery & fatigue",
      "Wound healing support",
      "Nutritional vitality"
    ],
    "dosage": "1 tablet daily after food.",
    "side_effects": [
      "None when taken as directed"
    ],
    "storage": "Store below 25\u00b0C protected from moisture.",
    "popular": true
  },
  {
    "id": "betadine-ointment",
    "name": "Betadine 10% Ointment",
    "generic": "Povidone Iodine",
    "form": "Gel",
    "strength": "20 g Tube (10% w/w)",
    "category": "Antibiotic",
    "prescription_required": false,
    "base_price": 125.0,
    "description": "Gold-standard broad-spectrum antiseptic microbicidal ointment that kills bacteria, fungi, protozoa, and viruses on skin wounds and cuts.",
    "uses": [
      "Minor cuts, wounds, burns, and abrasions",
      "Post-surgical suture wound care",
      "Infection prevention in ulcers"
    ],
    "dosage": "Clean the wound and apply a small layer 1 to 2 times daily. May be covered with a sterile gauze bandage.",
    "side_effects": [
      "Mild local skin irritation or brown staining"
    ],
    "storage": "Store below 25\u00b0C. Do not freeze.",
    "popular": true
  },
  {
    "id": "soframycin-cream",
    "name": "Soframycin Skin Cream",
    "generic": "Framycetin Sulfate",
    "form": "Gel",
    "strength": "30 g (1% w/w)",
    "category": "Antibiotic",
    "prescription_required": false,
    "base_price": 65.0,
    "description": "Topical antibacterial aminoglycoside cream specifically indicated for infected wounds, cuts, abrasions, boils, and minor burns.",
    "uses": [
      "Bacterial skin infections",
      "Infected cuts, scrapes, and abrasions",
      "Minor burns and scalds",
      "Boils (furunculosis)"
    ],
    "dosage": "Apply gently to the affected area 1 to 3 times daily after cleaning.",
    "side_effects": [
      "Rarely allergic skin sensitization"
    ],
    "storage": "Keep tube tightly capped below 25\u00b0C.",
    "popular": true
  },
  {
    "id": "candid-b-cream",
    "name": "Candid-B Cream",
    "generic": "Clotrimazole and Beclomethasone Dipropionate",
    "form": "Gel",
    "strength": "20 g Tube",
    "category": "Allergy",
    "prescription_required": true,
    "base_price": 165.0,
    "description": "Dual antifungal and anti-inflammatory cream providing rapid relief from severe itching, redness, ringworm, and fungal skin infections.",
    "uses": [
      "Fungal skin infections (Ringworm/Tinea)",
      "Jock itch and athlete's foot",
      "Candidal intertrigo with inflammation and itching"
    ],
    "dosage": "Apply a thin film to the clean dry affected area twice daily for 2 to 4 weeks.",
    "side_effects": [
      "Mild burning or stinging sensation"
    ],
    "storage": "Store below 25\u00b0C in original carton.",
    "popular": true
  },
  {
    "id": "refresh-tears",
    "name": "Refresh Tears Lubricant Eye Drops",
    "generic": "Carboxymethylcellulose Sodium",
    "form": "Syrup",
    "strength": "10 mL (0.5% w/v)",
    "category": "Allergy",
    "prescription_required": false,
    "base_price": 150.0,
    "description": "Sterile soothing artificial tears lubricating solution that restores moisture, relieves dry, burning, and strained eyes from screen usage.",
    "uses": [
      "Dry eye syndrome",
      "Burning, irritation, and eye strain from computer screens",
      "Environmental dust and wind exposure"
    ],
    "dosage": "Instill 1 to 2 drops in the affected eye(s) 3 to 4 times daily as needed.",
    "side_effects": [
      "Temporary transient blurriness right after instillation"
    ],
    "storage": "Store below 25\u00b0C. Discard 30 days after opening.",
    "popular": true
  },
  {
    "id": "ciplox-eye-drops",
    "name": "Ciplox Eye/Ear Drops",
    "generic": "Ciprofloxacin Hydrochloride",
    "form": "Syrup",
    "strength": "10 mL (0.3% w/v)",
    "category": "Antibiotic",
    "prescription_required": true,
    "base_price": 24.0,
    "description": "Broad-spectrum antibacterial fluoroquinolone ophthalmic and otic solution for acute bacterial conjunctivitis (pink eye) and ear infections.",
    "uses": [
      "Bacterial conjunctivitis (pink eye)",
      "Corneal ulcers",
      "Outer ear bacterial infections (Otitis externa)"
    ],
    "dosage": "Instill 1 to 2 drops in affected eye every 4 hours while awake for 7 days.",
    "side_effects": [
      "Mild local burning or white crystalline residue on lashes"
    ],
    "storage": "Store protected from direct light. Do not touch dropper tip.",
    "popular": true
  }
]"""
MASSIVE_MEDICINES = json.loads(MEDICINES_DATA)

def seed_massive():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        print(f"Seeding {len(MASSIVE_MEDICINES)} comprehensive medicines into SQLite database...")
        for m in MASSIVE_MEDICINES:
            existing = db.query(Medicine).filter(Medicine.id == m["id"]).first()
            if existing:
                existing.name = m["name"]
                existing.generic = m["generic"]
                existing.form = m["form"]
                existing.strength = m["strength"]
                existing.category = m["category"]
                existing.prescription_required = m["prescription_required"]
                existing.base_price = m["base_price"]
                existing.description = m["description"]
                existing.uses = m["uses"]
                existing.dosage = m["dosage"]
                existing.side_effects = m["side_effects"]
                existing.storage = m["storage"]
                existing.popular = m["popular"]
            else:
                med = Medicine(
                    id=m["id"],
                    name=m["name"],
                    generic=m["generic"],
                    form=m["form"],
                    strength=m["strength"],
                    category=m["category"],
                    prescription_required=m["prescription_required"],
                    base_price=m["base_price"],
                    description=m["description"],
                    uses=m["uses"],
                    dosage=m["dosage"],
                    side_effects=m["side_effects"],
                    storage=m["storage"],
                    popular=m["popular"]
                )
                db.add(med)
        db.commit()
        print("Database medicines committed successfully!")

        pharmacies = db.query(Pharmacy).all()
        medicines = db.query(Medicine).all()
        existing_stocks = set(db.query(PharmacyStock.pharmacy_id, PharmacyStock.medicine_id).all())
        
        new_stocks = []
        for p in pharmacies:
            for idx, m in enumerate(medicines):
                if (p.id, m.id) not in existing_stocks:
                    is_rare = m.category == "Rare & Orphan"
                    h = abs(hash(p.id + m.id))
                    if is_rare:
                        status = "Available" if (h % 3 == 0) else "Low stock"
                        qty = 1 + (h % 3)
                    else:
                        status = "Available" if (h % 6 != 0) else "Low stock"
                        qty = 10 + (h % 45)
                    price_var = 1.0 + ((h % 7) - 3) * 0.02
                    new_stocks.append(
                        PharmacyStock(
                            pharmacy_id=p.id,
                            medicine_id=m.id,
                            status=status,
                            quantity=qty,
                            price=round(m.base_price * price_var, 1),
                            last_updated="Verified live"
                        )
                    )
        if new_stocks:
            db.bulk_save_objects(new_stocks)
            db.commit()
        print(f"Synchronized {len(new_stocks)} stock records across {len(pharmacies)} pharmacies!")
    finally:
        db.close()

if __name__ == "__main__":
    seed_massive()
