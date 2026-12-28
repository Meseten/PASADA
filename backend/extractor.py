import re
import io
from docx import Document
import pandas as pd

def clean_field(text):
    if not text: return ""
    # Violently strips any overlapping labels that got caught by sloppy table formatting
    labels_to_strip = [r"Plate\s*No\.?[\:\s]*", r"Route[\:\s]*", r"Chassis\s*No\.?[\:\s]*", r"Make[\:\s]*", r"TERMS.*"]
    for label in labels_to_strip:
        text = re.sub(rf"(?i){label}.*$", "", text)
    return text.strip()

def extract_docx_data(contents, default_route, current_year):
    doc = Document(io.BytesIO(contents))
    
    text_blocks = []
    for p in doc.paragraphs:
        if p.text.strip(): text_blocks.append(p.text.strip())
    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                for p in cell.paragraphs:
                    if p.text.strip(): text_blocks.append(p.text.strip())
                    
    # Inject pipe walls to stop fields from merging
    full_text = " || ".join(text_blocks)
    full_text = re.sub(r'\s+', ' ', full_text)
    
    def get_match(pattern):
        match = re.search(pattern, full_text, re.IGNORECASE)
        return match.group(1).strip() if match else ""

    # Strict lookaheads to isolate exact values
    op_name = get_match(r"NAME\s*[\:\.]+\s*(.*?)(?=\|\||\bADDRESS\b|\bMotor\b)")
    address = get_match(r"ADDRESS\s*[\:\.]+\s*(.*?)(?=\|\||\bMotor\b|\bChassis\b|\bMake\b)")
    raw_motor = get_match(r"Motor\s*No\.?[\s\:]+(.*?)(?=\|\||\bPlate\b|\bChassis\b|\bMake\b)")
    raw_plate = get_match(r"Plate\s*No\.?[\s\:]+(.*?)(?=\|\||\bChassis\b|\bRoute\b|\bMake\b)")
    raw_chassis = get_match(r"Chassis\s*No\.?[\s\:]+(.*?)(?=\|\||\bRoute\b|\bMake\b)")
    make = get_match(r"Make\s*[\:\.]+\s*(.*?)(?=\|\||\bTERMS\b)")
    physical_route = get_match(r"Route\s*[\:\.]+\s*(.*?)(?=\|\||\bMake\b|\bPlate\b|\bTERMS\b)")

    # Run through the scrubber to prevent duplicate labels
    raw_motor = clean_field(raw_motor)
    raw_plate = clean_field(raw_plate)
    raw_chassis = clean_field(raw_chassis)
    make = clean_field(make)
    physical_route = clean_field(physical_route)

    # UPDATED: Fault-Tolerant Universal SBN Extractor (Ignores spaces, handles optional years)
    sbn_match = re.search(r"([A-Z]{2,5}\s*[\-\–]\s*\d{3,}(?:\s*[\-\–]\s*\d{2,4})?)", full_text, re.IGNORECASE)
    # Never invent a placeholder SBN. The old fallback ({route}-000-{yy})
    # was rejected later by the import check and skipped without a clear
    # error, which hid the real problem: the document has no readable SBN.
    sbn_no = re.sub(r'\s+', '', sbn_match.group(1)).replace('–', '-').strip() if sbn_match else ""

    # Robust Date matching targeting multiple configurations (alpha, numeric, spaced combinations)
    date_match = re.search(r"(?:Date Issued|Given this)[:\s]*([a-zA-Z]+\s+\d{1,2},?\s+\d{4}|\d{1,2}[/\-]\d{1,2}[/\-]\d{2,4}|\d{4}[/\-]\d{1,2}[/\-]\d{1,2}|\d{1,2}[\s\-]+[a-zA-Z]{3,}[\s\-]+\d{2,4})", full_text, re.IGNORECASE)
    try:
        if date_match:
            dt = pd.to_datetime(date_match.group(1), errors='coerce')
            issue_date = dt.to_pydatetime() if pd.notna(dt) else None
        else:
            issue_date = None
    except Exception:
        issue_date = None

    return {
        "sbn_no": sbn_no.upper(),
        "operator_name": op_name.upper(),
        "address": address.upper(),
        "motor_no": raw_motor.upper(),
        "plate_no": raw_plate.upper(),
        "chassis_no": raw_chassis.upper(),
        "make": make.upper(),
        "driving_route": physical_route.upper() if physical_route else default_route.upper(),
        "issue_date": issue_date
    }