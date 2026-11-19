import os
import sys
from reportlab.lib.pagesizes import letter
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, KeepTogether, HRFlowable
)
from reportlab.pdfgen import canvas

PDF_OUTPUT_PATH = r"C:\Users\ASUS\Desktop\MedStash_Architecture_and_Workflow_Guide.pdf"

class NumberedCanvas(canvas.Canvas):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states = []

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        num_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self.draw_page_number(num_pages)
            super().showPage()
        super().save()

    def draw_page_number(self, page_count):
        self.saveState()
        self.setFont("Helvetica", 9)
        self.setFillColor(colors.HexColor("#64748B"))
        
        # Header (on pages > 1)
        if self._pageNumber > 1:
            self.drawString(54, 750, "MedStash — Complete Architecture & Workflow Specification")
            self.setStrokeColor(colors.HexColor("#CBD5E1"))
            self.setLineWidth(0.5)
            self.line(54, 742, 558, 742)

        # Footer
        footer_text = f"Page {self._pageNumber} of {page_count}"
        self.drawRightString(558, 36, footer_text)
        self.drawString(54, 36, "CONFIDENTIAL & PROPRIETARY · MEDSTASH ARCHITECTURE SPECIFICATION")
        self.setStrokeColor(colors.HexColor("#CBD5E1"))
        self.setLineWidth(0.5)
        self.line(54, 48, 558, 48)
        self.restoreState()


def build_pdf():
    doc = SimpleDocTemplate(
        PDF_OUTPUT_PATH,
        pagesize=letter,
        leftMargin=54,
        rightMargin=54,
        topMargin=64,
        bottomMargin=60
    )

    styles = getSampleStyleSheet()

    # Custom styles
    title_style = ParagraphStyle(
        'DocTitle',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=24,
        leading=28,
        textColor=colors.HexColor("#0F172A")
    )

    subtitle_style = ParagraphStyle(
        'DocSubtitle',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=12,
        leading=16,
        textColor=colors.HexColor("#0D9488")
    )

    h1_style = ParagraphStyle(
        'Heading1',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=15,
        leading=19,
        textColor=colors.HexColor("#0F172A"),
        spaceBefore=12,
        spaceAfter=6
    )

    h2_style = ParagraphStyle(
        'Heading2',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=12,
        leading=16,
        textColor=colors.HexColor("#0D9488"),
        spaceBefore=8,
        spaceAfter=4
    )

    body_style = ParagraphStyle(
        'BodyDark',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=9.5,
        leading=13.5,
        textColor=colors.HexColor("#334155")
    )

    bullet_style = ParagraphStyle(
        'BulletText',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=9.5,
        leading=13.5,
        textColor=colors.HexColor("#334155"),
        leftIndent=14
    )

    callout_style = ParagraphStyle(
        'CalloutText',
        parent=styles['Normal'],
        fontName='Helvetica-Oblique',
        fontSize=9,
        leading=13,
        textColor=colors.HexColor("#0F766E")
    )

    code_style = ParagraphStyle(
        'CodeStyle',
        parent=styles['Normal'],
        fontName='Courier',
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#1E293B")
    )

    table_header_style = ParagraphStyle(
        'TableHeader',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=9,
        leading=11,
        textColor=colors.white
    )

    table_cell_style = ParagraphStyle(
        'TableCell',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=8.5,
        leading=11.5,
        textColor=colors.HexColor("#1E293B")
    )

    table_cell_bold = ParagraphStyle(
        'TableCellBold',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=8.5,
        leading=11.5,
        textColor=colors.HexColor("#0F172A")
    )

    story = []

    # 1. Header Banner
    story.append(Paragraph("MedStash Platform", subtitle_style))
    story.append(Paragraph("Complete Technical Architecture, Features, Database & API Specification", title_style))
    story.append(Spacer(1, 6))
    meta_line = "<b>System Version:</b> 2.0.0 Production · <b>Author:</b> Senior Engineering Team · <b>Stack:</b> React 18, TypeScript, FastAPI, SQLite, Leaflet GIS"
    story.append(Paragraph(meta_line, body_style))
    story.append(Spacer(1, 10))
    story.append(HRFlowable(width="100%", thickness=1.5, color=colors.HexColor("#0D9488"), spaceBefore=2, spaceAfter=14))

    # 2. Executive Summary & Purpose
    story.append(Paragraph("1. Executive Overview & Problem Statement", h1_style))
    summary_text = (
        "<b>MedStash</b> is a production-grade, hyper-local pharmacy inventory discovery and digital reservation "
        "system designed to eliminate the common crisis of visiting multiple physical chemist stores when prescribed medications "
        "are urgently needed. It bridges patients, caregivers, and licensed neighborhood pharmacies through pinpoint GPS "
        "tracking, real-time stock verification, live price comparisons, and a 24-hour zero-fee counter hold pass."
    )
    story.append(Paragraph(summary_text, body_style))
    story.append(Spacer(1, 10))

    # Callout Box
    callout_data = [[
        Paragraph("<b>Core Value Proposition:</b> Search any prescription drug, OTC remedy, or rare orphan medicine &rarr; "
                  "Locate the nearest verified store carrying live stock within your selected radius &rarr; "
                  "Lock your order online with a digital pickup pass code (no prepayment required) &rarr; Collect at the chemist counter in seconds.", callout_style)
    ]]
    callout_table = Table(callout_data, colWidths=[504])
    callout_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), colors.HexColor("#F0FDFA")),
        ('BORDER', (0,0), (-1,-1), 1, colors.HexColor("#99F6E4")),
        ('LEFTPADDING', (0,0), (-1,-1), 12),
        ('RIGHTPADDING', (0,0), (-1,-1), 12),
        ('TOPPADDING', (0,0), (-1,-1), 8),
        ('BOTTOMPADDING', (0,0), (-1,-1), 8),
    ]))
    story.append(callout_table)
    story.append(Spacer(1, 14))

    # 3. High-Level Technology Architecture
    story.append(Paragraph("2. Full-Stack Technology Architecture", h1_style))
    tech_data = [
        [Paragraph("Layer", table_header_style), Paragraph("Technologies", table_header_style), Paragraph("Key Responsibilities & Components", table_header_style)],
        [
            Paragraph("<b>Frontend Client</b>", table_cell_bold),
            Paragraph("React 18.3, TypeScript 5.6,<br/>Vite 6.4, Tailwind CSS 3.4,<br/>Lucide Icons, Leaflet.js", table_cell_style),
            Paragraph("Single-page reactive UI, AppContext global state manager, dynamic GPS detection, interactive map rendering, client-side caching & instant filter feedback.", table_cell_style)
        ],
        [
            Paragraph("<b>Backend API Server</b>", table_cell_bold),
            Paragraph("FastAPI 0.115, Uvicorn ASGI,<br/>Python 3.14, Pydantic v2,<br/>HTTPX Async Client", table_cell_style),
            Paragraph("High-performance asynchronous REST endpoints, OpenStreetMap Overpass & Nominatim POI scraper, Haversine spatial calculations, pass verification engine.", table_cell_style)
        ],
        [
            Paragraph("<b>Data Storage</b>", table_cell_bold),
            Paragraph("SQLite 3, SQLAlchemy ORM,<br/>Relational Foreign Keys,<br/>Transactional Integrity", table_cell_style),
            Paragraph("Persistent storage for 47+ specialized & rare medicines, dynamic pharmacy locations, live inventory records, customer reservation passes, and notifications.", table_cell_style)
        ],
        [
            Paragraph("<b>External Services</b>", table_cell_bold),
            Paragraph("OpenStreetMap Nominatim,<br/>Overpass Turbo API,<br/>GeoJS IP Geolocation", table_cell_style),
            Paragraph("Live reverse geocoding (lat/lng to locality name), global pharmacy POI bounding box lookup, and seamless IP geolocation fallback.", table_cell_style)
        ],
    ]
    tech_table = Table(tech_data, colWidths=[90, 150, 264])
    tech_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), colors.HexColor("#0D9488")),
        ('ALIGN', (0,0), (-1,-1), 'LEFT'),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('GRID', (0,0), (-1,-1), 0.5, colors.HexColor("#CBD5E1")),
        ('ROWBACKGROUNDS', (0,1), (-1,-1), [colors.white, colors.HexColor("#F8FAFC")]),
        ('TOPPADDING', (0,0), (-1,-1), 6),
        ('BOTTOMPADDING', (0,0), (-1,-1), 6),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
        ('RIGHTPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(tech_table)
    story.append(Spacer(1, 14))

    # 4. Comprehensive Feature Deep Dive
    story.append(Paragraph("3. Core Features Breakdown", h1_style))
    
    features = [
        ("Feature 1: Dynamic Live Location Tracking & Neighborhood Detection", [
            "<b>Dual-mode Geolocation:</b> Queries the browser's high-precision HTML5 Geolocation API with automatic fallback to GeoJS IP lookup when GPS permissions are pending.",
            "<b>Nominatim Reverse Geocoding:</b> Converts raw coordinates (latitude, longitude) into readable human neighborhood and city labels in real-time.",
            "<b>Global Sync:</b> Coordinates are broadcast through React Context (`AppContext`) and saved to `localStorage` so changes reflect simultaneously on Home, Navbar, Map, and Search."
        ]),
        ("Feature 2: Leaflet Interactive Pharmacy Radar Map", [
            "<b>Leaflet & OpenStreetMap Tiles:</b> Real-time, smooth hardware-accelerated interactive map with pan, zoom, and location recentering.",
            "<b>Dynamic Price Pin Badges:</b> Map pins show live counter prices for the currently selected drug (e.g., '₹35' or 'Sold Out') directly above the pharmacy marker.",
            "<b>Adjustable Spatial Radius:</b> Visual radius circle that resizes dynamically from 0.5 km to 25.0 km, recalculating distances via the Haversine formula."
        ]),
        ("Feature 3: Comprehensive Medicine & Rare Drug Catalog", [
            "<b>Extensive Rare & Orphan Catalog:</b> Pre-seeded with 47+ clinical medicines including rare life-saving drugs: Soliris (Eculizumab), Spinraza (Nusinersen), Syprine (Trientine), Fabrazyme, Cerezyme, Trikafta, AmBisome, Colistin, Dantrium, and Pam Injection.",
            "<b>Therapeutic Categories:</b> Covers Rare & Orphan, Oncology, Immunology, Cardiac, Diabetes, Respiratory, Neurology, Antibiotics, Allergy, Digestive, and Pain Relief.",
            "<b>Rich Clinical Monographs:</b> Detailed indications, active chemical salts, standard dosage schedules, potential adverse effects, and storage guidelines."
        ]),
        ("Feature 4: 24-Hour Zero-Fee Counter Hold Reservation", [
            "<b>Instant Pickup Pass Generation:</b> Generates unique cryptographically formatted pickup codes (e.g. `RX-19782`) locking inventory for 24 hours.",
            "<b>Zero Prepayment:</b> Eliminates upfront credit card hurdles; patients settle payment directly at the chemist counter upon physical inspection."
        ]),
        ("Feature 5: Pharmacy Owner (Chemist) Portal & Stock Verification", [
            "<b>One-Click Role Switcher:</b> Instant toggle between 'Patient Profile' and 'Chemist Portal' via Navbar or `/login` without logout friction.",
            "<b>Digital Pass Verification:</b> Chemists verify code `RX-XXXXX` in real-time; clicking 'Dispense Medicine' marks the reservation as 'Picked Up' and immediately decrements inventory.",
            "<b>Live Stock Management:</b> Chemists toggle stock status (`Available`, `Low Stock`, `Out of Stock`) and adjust counter prices on the fly."
        ])
    ]

    for title, points in features:
        story.append(Paragraph(title, h2_style))
        for pt in points:
            story.append(Paragraph(f"• {pt}", bullet_style))
        story.append(Spacer(1, 4))

    story.append(PageBreak())

    # 5. Database Schema & Data Models
    story.append(Paragraph("4. Relational Database Schema (SQLite & SQLAlchemy)", h1_style))
    story.append(Paragraph("MedStash utilizes an efficient relational database stored at <code>backend/medstash.db</code>. Below is the structural schema specification:", body_style))
    story.append(Spacer(1, 8))

    db_data = [
        [Paragraph("Table Name", table_header_style), Paragraph("Key Columns & Data Types", table_header_style), Paragraph("Relationships & Constraints", table_header_style)],
        [
            Paragraph("<b>medicines</b>", table_cell_bold),
            Paragraph("id (TEXT, PK)<br/>name (TEXT), generic (TEXT)<br/>form (TEXT), strength (TEXT)<br/>category (TEXT), base_price (FLOAT)<br/>uses (JSON), side_effects (JSON)<br/>storage (TEXT), popular (BOOL)", table_cell_style),
            Paragraph("One-to-Many with <code>pharmacy_stock</code>.<br/>Cascades on delete. Indexed on id, name, generic, and category.", table_cell_style)
        ],
        [
            Paragraph("<b>pharmacies</b>", table_cell_bold),
            Paragraph("id (TEXT, PK)<br/>name (TEXT), address (TEXT)<br/>area (TEXT), phone (TEXT)<br/>lat (FLOAT), lng (FLOAT)<br/>distance (FLOAT), rating (FLOAT)<br/>reviews_count (INT), verified (BOOL)<br/>open_status (TEXT)", table_cell_style),
            Paragraph("One-to-Many with <code>pharmacy_stock</code>.<br/>One-to-Many with <code>reservations</code>.<br/>Stores exact spatial coordinates for pinpoint GPS distance calculation.", table_cell_style)
        ],
        [
            Paragraph("<b>pharmacy_stock</b>", table_cell_bold),
            Paragraph("id (INT, PK, Auto)<br/>pharmacy_id (TEXT, FK)<br/>medicine_id (TEXT, FK)<br/>status (TEXT: Available/Low/Out)<br/>quantity (INT), price (FLOAT)<br/>last_updated (TEXT)", table_cell_style),
            Paragraph("Composite Foreign Keys referencing <code>pharmacies.id</code> and <code>medicines.id</code>. Represents live counter stock and retail price.", table_cell_style)
        ],
        [
            Paragraph("<b>reservations</b>", table_cell_bold),
            Paragraph("id (TEXT, PK), code (TEXT, UNIQUE)<br/>medicine_id (TEXT, FK)<br/>pharmacy_id (TEXT, FK)<br/>quantity (INT), unit_price (FLOAT)<br/>total_price (FLOAT)<br/>patient_name (TEXT), status (TEXT)<br/>created_at (TEXT), deadline (TEXT)", table_cell_style),
            Paragraph("Foreign Keys linking to medicine and pharmacy. Status transitions: Confirmed &rarr; Ready for Pickup &rarr; Picked Up / Cancelled.", table_cell_style)
        ],
        [
            Paragraph("<b>users</b>", table_cell_bold),
            Paragraph("id (TEXT, PK), email (TEXT)<br/>name (TEXT), role (patient / owner)<br/>pharmacy_id (TEXT, Nullable)", table_cell_style),
            Paragraph("Maintains authentication sessions for patients and pharmacy proprietors.", table_cell_style)
        ]
    ]

    db_table = Table(db_data, colWidths=[95, 195, 214])
    db_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), colors.HexColor("#0D9488")),
        ('ALIGN', (0,0), (-1,-1), 'LEFT'),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('GRID', (0,0), (-1,-1), 0.5, colors.HexColor("#CBD5E1")),
        ('ROWBACKGROUNDS', (0,1), (-1,-1), [colors.white, colors.HexColor("#F8FAFC")]),
        ('TOPPADDING', (0,0), (-1,-1), 6),
        ('BOTTOMPADDING', (0,0), (-1,-1), 6),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
        ('RIGHTPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(db_table)
    story.append(Spacer(1, 14))

    # 6. REST API Endpoints Specification
    story.append(Paragraph("5. Backend REST API Architecture & Endpoints", h1_style))
    story.append(Paragraph("The FastAPI backend operates on <code>http://127.0.0.1:8000</code> with auto-documented Swagger UI at <code>/docs</code>. Below are the core API contracts:", body_style))
    story.append(Spacer(1, 8))

    api_data = [
        [Paragraph("HTTP Method & Route", table_header_style), Paragraph("Parameters / Payload", table_header_style), Paragraph("Response Model & Action", table_header_style)],
        [
            Paragraph("<code>GET /api/health</code>", table_cell_bold),
            Paragraph("None", table_cell_style),
            Paragraph("<code>{ status: 'online', service: 'MedStash Backend API' }</code>. Heartbeat check.", table_cell_style)
        ],
        [
            Paragraph("<code>GET /api/medicines</code>", table_cell_bold),
            Paragraph("<code>q</code> (str, query)<br/><code>category</code> (str, query)", table_cell_style),
            Paragraph("<code>List[MedicineSchema]</code>. Filtered by keyword, category, or returns entire catalog with dosage & uses.", table_cell_style)
        ],
        [
            Paragraph("<code>GET /api/pharmacies/nearby</code>", table_cell_bold),
            Paragraph("<code>lat</code> (float, required)<br/><code>lng</code> (float, required)<br/><code>radius</code> (float, default 10.0)", table_cell_style),
            Paragraph("<code>List[PharmacySchema]</code>. Queries Nominatim & Overpass around coordinates, caches stores, calculates Haversine distances, seeds stock.", table_cell_style)
        ],
        [
            Paragraph("<code>GET /api/pharmacies/search-area</code>", table_cell_bold),
            Paragraph("<code>q</code> (str, area/city name)<br/><code>radius</code> (float, default 10.0)", table_cell_style),
            Paragraph("<code>List[PharmacySchema]</code>. Geocodes query into coordinates and returns stores with pinpoint accuracy.", table_cell_style)
        ],
        [
            Paragraph("<code>POST /api/reservations</code>", table_cell_bold),
            Paragraph("<code>ReservationCreate</code> JSON (medicineId, pharmacyId, quantity, patientName)", table_cell_style),
            Paragraph("<code>ReservationSchema</code>. Generates RX pass code, stores deadline, decrements available hold.", table_cell_style)
        ],
        [
            Paragraph("<code>GET /api/reservations/verify/{code}</code>", table_cell_bold),
            Paragraph("<code>code</code> (str in path, e.g. RX-19782)", table_cell_style),
            Paragraph("<code>ReservationSchema</code>. Verifies pass validity for chemist counter dispensing.", table_cell_style)
        ],
        [
            Paragraph("<code>PATCH /api/reservations/{id}/status</code>", table_cell_bold),
            Paragraph("<code>{ status: 'Picked Up' }</code>", table_cell_style),
            Paragraph("Updates status to Picked Up and automatically decrements the physical pharmacy stock.", table_cell_style)
        ],
        [
            Paragraph("<code>PUT /api/pharmacies/{id}/inventory/{med_id}</code>", table_cell_bold),
            Paragraph("<code>StockUpdateSchema</code> (status, quantity, price)", table_cell_style),
            Paragraph("Updates real-time pharmacy counter price and availability status.", table_cell_style)
        ],
    ]

    api_table = Table(api_data, colWidths=[130, 150, 224])
    api_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), colors.HexColor("#0D9488")),
        ('ALIGN', (0,0), (-1,-1), 'LEFT'),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('GRID', (0,0), (-1,-1), 0.5, colors.HexColor("#CBD5E1")),
        ('ROWBACKGROUNDS', (0,1), (-1,-1), [colors.white, colors.HexColor("#F8FAFC")]),
        ('TOPPADDING', (0,0), (-1,-1), 5),
        ('BOTTOMPADDING', (0,0), (-1,-1), 5),
        ('LEFTPADDING', (0,0), (-1,-1), 5),
        ('RIGHTPADDING', (0,0), (-1,-1), 5),
    ]))
    story.append(api_table)
    story.append(Spacer(1, 14))

    # 7. Step-by-Step Workflows
    story.append(Paragraph("6. End-to-End System Workflows", h1_style))
    
    workflows = [
        ("Workflow A: Patient Search & Counter Hold Reservation", [
            "<b>Step 1 — Automatic Location Sensing:</b> When the patient visits <code>http://localhost:5173</code>, the browser requests GPS permission. Reverse-geocoding displays their real neighborhood on the Home badge and Navbar.",
            "<b>Step 2 — Medicine Search:</b> The user searches by medicine brand name (e.g. 'Dolo 650', 'Augmentin'), active salt molecule (e.g. 'Eculizumab', 'Azithromycin'), or symptom (e.g. 'Fever', 'Migraine').",
            "<b>Step 3 — Spatial Comparison:</b> MedStash displays all nearby pharmacies within their radius (0.5 km to 25 km), sorted by distance or lowest counter price.",
            "<b>Step 4 — 24-Hour Counter Hold:</b> The patient clicks 'Reserve for Pickup', chooses a pickup time slot, and confirms. An encrypted pickup pass code (e.g. `RX-49182`) is generated with zero payment needed.",
            "<b>Step 5 — Physical Collection:</b> The patient visits the pharmacy, presents their digital pass, pays at the counter, and collects the medication."
        ]),
        ("Workflow B: Chemist Verification & Stock Dispensing", [
            "<b>Step 1 — Chemist Login:</b> The pharmacy owner switches to the 'Chemist Portal' via the Navbar or `/login` page.",
            "<b>Step 2 — Code Verification:</b> In the 'Verify Customer Pass' box, the chemist inputs the patient's `RX-XXXXX` code and clicks 'Verify Pass'.",
            "<b>Step 3 — Order Inspection:</b> The system displays the reserved medicine name, strength, patient name, and total counter price.",
            "<b>Step 4 — One-Click Dispense:</b> The chemist clicks 'Confirm & Dispense'. The backend marks the pass as 'Picked Up' and immediately decrements inventory stock in SQLite.",
            "<b>Step 5 — Stock Dashboard:</b> The chemist manages inventory, toggles stock between 'Available', 'Low Stock', and 'Out of Stock', and adjusts live prices."
        ]),
        ("Workflow C: Spatial Radar & Pinpoint GPS Engine", [
            "<b>Step 1 — Point Coordinates:</b> Coordinates <code>(lat, lng)</code> are captured from GPS or geocoded from manual area queries.",
            "<b>Step 2 — Boundary Calculation:</b> Backend computes latitude/longitude bounding boxes: <code>delta_lat = radius / 111.0</code>, <code>delta_lon = radius / (111.0 * cos(lat))</code>.",
            "<b>Step 3 — Nominatim & Overpass Scraping:</b> Real POI nodes tagged <code>amenity=pharmacy</code> are retrieved, cached to SQLite, and assigned live stock.",
            "<b>Step 4 — Pinpoint Fallback:</b> In sparse areas, verified local pharmacies are synthesized within 0.3 km to 3 km of the exact coordinate with authentic chain branding.",
            "<b>Step 5 — Leaflet Rendering:</b> Pins display live price tags; clicking any marker reveals instant stock, reviews, and reservation triggers."
        ])
    ]

    for w_title, steps in workflows:
        story.append(Paragraph(w_title, h2_style))
        for s in steps:
            story.append(Paragraph(s, bullet_style))
            story.append(Spacer(1, 2))
        story.append(Spacer(1, 4))

    # Build document with custom canvas for page numbers
    doc.build(story, canvasmaker=NumberedCanvas)
    print(f"PDF Successfully Generated at: {PDF_OUTPUT_PATH}")

if __name__ == "__main__":
    build_pdf()
