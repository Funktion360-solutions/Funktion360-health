export const programs = [
  {
    "id": "core",
    "name": "Health Core",
    "path": "/",
    "description": "Central patientjournal",
    "icon": "cross",
    "color": "#266cba"
  },
  {
    "id": "practice",
    "name": "Lægepraksis",
    "path": "/practice",
    "description": "Konsultation og booking",
    "icon": "clipboard",
    "color": "#4676b2"
  },
  {
    "id": "medication",
    "name": "SIM-FMK",
    "path": "/medication",
    "description": "Ordinationer og recepter",
    "icon": "pill",
    "color": "#497fa4"
  },
  {
    "id": "pharmacy",
    "name": "Funktion360 Apotek",
    "path": "/pharmacy",
    "description": "Receptekspedition og lager",
    "icon": "bottle",
    "color": "#418665"
  },
  {
    "id": "hospital",
    "name": "Hospital",
    "path": "/hospital",
    "description": "Indlæggelse og sengeafsnit",
    "icon": "hospital",
    "color": "#346eaa"
  },
  {
    "id": "emergency",
    "name": "Akutmodtagelse",
    "path": "/emergency",
    "description": "Patienttavle og patientflow",
    "icon": "ambulance",
    "color": "#b44d40"
  },
  {
    "id": "laboratory",
    "name": "Laboratorie (LIS)",
    "path": "/laboratory",
    "description": "Rekvisitioner og analysesvar",
    "icon": "flask",
    "color": "#7963a9"
  },
  {
    "id": "radiology",
    "name": "RIS/PACS",
    "path": "/radiology",
    "description": "Billeddiagnostik",
    "icon": "scan",
    "color": "#4b5c72"
  },
  {
    "id": "homecare",
    "name": "Funktion360 Omsorg",
    "path": "/homecare",
    "description": "Kommunale borgerforløb",
    "icon": "house",
    "color": "#408b89"
  },
  {
    "id": "admin",
    "name": "SIM Directory",
    "path": "/admin",
    "description": "Brugere og adgangsstyring",
    "icon": "users",
    "color": "#b18b40"
  },
  {
    "id": "integration",
    "name": "Systemcenter",
    "path": "/integration",
    "description": "Gateway og meddelelseskø",
    "icon": "network",
    "color": "#526e91"
  },
  {
    "id": "simulation",
    "name": "Simulationskontrol",
    "path": "/simulation",
    "description": "Virtuelt ur og scenarier",
    "icon": "clock",
    "color": "#527782"
  },
  {"id":"mail","name":"Intern post","path":"/mail","description":"Indbakke og sendt post","icon":"clipboard","color":"#b58a43"},
  {"id":"system","name":"Systemkonfiguration","path":"/system","description":"Konfiguration og releasekontrol","icon":"network","color":"#466888"}
] as const;
export type Program=typeof programs[number];
export type ProgramId=Program["id"];
