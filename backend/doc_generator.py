# 25010 Characteristic: Reliability

import os
import sys
import platform
import subprocess
import re
import copy
import uuid
from docx import Document
from docx.shared import Pt
from docx.table import _Row
from datetime import datetime
from database import BASE_DIR

def log_conversion_error(msg):
    try:
        log_path = os.path.join(BASE_DIR, "PASADA_CRASH_LOG.txt")
        with open(log_path, "a", encoding="utf-8") as f:
            f.write(f"[{datetime.now()}] DOC_GEN ERROR: {msg}\n")
    except Exception:
        # Logging must never raise into the caller.
        pass

def get_resource_path(relative_path):
    try:
        base_path = sys._MEIPASS
    except Exception:
        base_path = os.path.abspath(os.path.dirname(__file__))
    return os.path.join(base_path, relative_path)

def resolve_template_path(template_path):
    """Return the template file that should be used for this run.

    The Admin Console uploads a replacement into BASE_DIR (the data folder)
    under the canonical filename. That copy must win over the one shipped
    inside the app, so an amendment takes effect on the next print or
    download without a reinstall. The bundled copy is only the fallback.
    """
    if os.path.isabs(template_path):
        return template_path
    uploaded = os.path.join(BASE_DIR, template_path)
    if os.path.exists(uploaded):
        return uploaded
    return get_resource_path(template_path)

def replace_in_headers_and_footers(doc, mapping):
    for section in doc.sections:
        for part in (section.header, section.footer,
                     section.first_page_header, section.first_page_footer,
                     section.even_page_header, section.even_page_footer):
            if part is None:
                continue
            for paragraph in part.paragraphs:
                replace_text_in_paragraph(paragraph, mapping)
            for table in part.tables:
                for row in table.rows:
                    for cell in row.cells:
                        for paragraph in cell.paragraphs:
                            replace_text_in_paragraph(paragraph, mapping)

def replace_text_in_paragraph(paragraph, mapping):
    full_text = paragraph.text
    found_keys = [k for k in mapping.keys() if k in full_text]
    
    if not found_keys:
        return
        
    base_font_name = paragraph.runs[0].font.name if paragraph.runs else None
    base_font_size = paragraph.runs[0].font.size if paragraph.runs else None

    for run in paragraph.runs:
        run.text = ""

    pattern = re.compile("|".join(map(re.escape, found_keys)))
    parts = pattern.split(full_text)
    matches = pattern.findall(full_text)
    
    for i in range(len(parts)):
        if parts[i]:
            run = paragraph.add_run(parts[i])
            if base_font_name: run.font.name = base_font_name
            if base_font_size: run.font.size = base_font_size
            
        if i < len(matches):
            key = matches[i]
            val = str(mapping[key])
            run = paragraph.add_run(val)
            run.bold = True 
            
            if key in ["[SBN_NO]", "{{SBN_NO}}"]:
                run.font.size = Pt(12)
            elif base_font_size: 
                run.font.size = base_font_size
                
            if base_font_name: run.font.name = base_font_name

def clean_val(v):
    if not v: return ""
    s = str(v).strip().upper()
    if s in ["NAN", "NONE", "N/A", "UNKNOWN", "NULL"]: return ""
    return s

def generate_certificate(data: dict, settings: dict, template_path: str = "template.docx", output_dir: str = "exports", return_format: str = "pdf"):
    out_path = os.path.join(BASE_DIR, output_dir)
    if not os.path.exists(out_path):
        os.makedirs(out_path, exist_ok=True)

    actual_template_path = resolve_template_path(template_path)
    
    try:
        doc = Document(actual_template_path)
    except Exception as e:
        raise FileNotFoundError(f"Template not found at {actual_template_path}. Error: {e}")

    issue_date_obj = data.get("issue_date") or datetime.now()
    valid_until_obj = data.get("valid_until") or datetime(issue_date_obj.year, 12, 31)

    issue_date_str = f"{issue_date_obj.strftime('%B')} {issue_date_obj.day}, {issue_date_obj.year}"
    valid_until_str = f"{valid_until_obj.strftime('%B')} {valid_until_obj.day}, {valid_until_obj.year}"

    replacements = {
        "[SBN_NO]": data.get("sbn_no", ""),
        "{{SBN_NO}}": data.get("sbn_no", ""),
        "[NAME]": (data.get("operator_name") or "").upper(),
        "{{NAME}}": (data.get("operator_name") or "").upper(),
        "[ADDRESS]": (data.get("address") or "").upper(),
        "{{ADDRESS}}": (data.get("address") or "").upper(),
        "[MOTOR_NO]": clean_val(data.get("motor_no")),
        "{{MOTOR_NO}}": clean_val(data.get("motor_no")),
        "[CHASSIS_NO]": clean_val(data.get("chassis_no")),
        "{{CHASSIS_NO}}": clean_val(data.get("chassis_no")),
        "[MAKE]": clean_val(data.get("make")),
        "{{MAKE}}": clean_val(data.get("make")),
        "[PLATE_NO]": clean_val(data.get("plate_no")),
        "{{PLATE_NO}}": clean_val(data.get("plate_no")),
        "[ROUTE]": (data.get("driving_route") or "").upper(),
        "{{ROUTE}}": (data.get("driving_route") or "").upper(),
        "[ISSUE_DATE]": issue_date_str,
        "{{ISSUE_DATE}}": issue_date_str,
        "[VALID_UNTIL]": valid_until_str,
        "{{VALID_UNTIL}}": valid_until_str,
        "[CHAIRMAN_NAME]": (settings.get("committee_chair") or "RODRIGO A. CASTILLO").upper(),
        "{{CHAIRMAN_NAME}}": (settings.get("committee_chair") or "RODRIGO A. CASTILLO").upper()
    }

    for paragraph in doc.paragraphs:
        replace_text_in_paragraph(paragraph, replacements)

    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                for paragraph in cell.paragraphs:
                    replace_text_in_paragraph(paragraph, replacements)

    replace_in_headers_and_footers(doc, replacements)

    # --- Vehicle table: template is the source of truth ---------------------
    # Ang laki ng hanay (Motor/Chassis/Make | Plate/Route), ang tab ng bawat
    # label, at ang font size ng bawat value (11pt, Route 11.5pt bold) ay
    # naka-ayos na mismo sa template.docx ayon sa hiningi ng kliyente —
    # right-aligned na Plate No at Route, iisang linya lahat. WALANG
    # binabago ang code dito: hindi na hinahawakan ang tblGrid, hindi
    # pinapalitan ang laki ng font, at hindi nire-right-align ang anuman sa
    # runtime. Hangga't kasya ang value sa hanay (tingnan ang kapasidad sa
    # ibaba), iisang linya ito sa Word at sa PDF.
    #
    # Kapasidad ng iisang linya (sinukat: Tinos Bold ≙ Times New Roman Bold,
    # cell width minus label width; worst-case = pinakamalapad na karakter):
    #   Motor No.   ~19 karakter (typical mix ~20)
    #   Chassis No. ~19 karakter (typical mix ~20)
    #   Make        ~19 karakter (typical mix ~20)
    #   Plate No.   ~24 karakter (typical mix ~26)
    #   Route       ~26 karakter (typical mix ~28, 11pt gaya ng lahat)
    # Pinakamahaba sa production DB ngayon (6,137 records, sinusukat lahat):
    # motor 20, chassis 19, plate 8, route 24 (BBSTODA) — WALANG overflow
    # sa anumang field, iisang linya lahat sa 11pt.

    raw_name = data.get('operator_name', 'Unknown')
    safe_name = re.sub(r'[^A-Za-z0-9_\-]', '', str(raw_name).replace(' ', '_')) or "Unknown"
    raw_sbn = data.get('sbn_no') or 'NO_SBN'
    safe_sbn = re.sub(r'[^A-Za-z0-9_\-]', '', str(raw_sbn).replace(' ', '_')) or "NO_SBN"
    # Unique suffix: two operators can share a name, and a batch can generate
    # the same certificate twice. A shared filename overwrote each other's
    # file and put the wrong certificate into the merged PDF or ZIP.
    file_stem = f"MTOP_{safe_sbn}_{safe_name}_{uuid.uuid4().hex[:8]}"

    docx_path = os.path.abspath(os.path.join(out_path, f"{file_stem}.docx"))
    doc.save(docx_path)

    if return_format == "docx":
        return docx_path, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

    pdf_path = os.path.abspath(os.path.join(out_path, f"{file_stem}.pdf"))
    # Remove any PDF from an earlier run first: a failed conversion must not
    # hand back an old file that still shows the previous template or data.
    if os.path.exists(pdf_path):
        try:
            os.remove(pdf_path)
        except OSError:
            pass
    
    try:
        if platform.system() == "Windows":
            word = None
            try:
                import pythoncom
                import win32com.client
                pythoncom.CoInitialize() 
                word = win32com.client.DispatchEx("Word.Application")
                word.Visible = False
                word.DisplayAlerts = 0
                doc_obj = word.Documents.Open(docx_path, ReadOnly=True)
                doc_obj.SaveAs(pdf_path, FileFormat=17)
                doc_obj.Close()
                if os.path.exists(pdf_path): return pdf_path, "application/pdf"
            except Exception as e:
                log_conversion_error(f"Windows COM PDF conversion failed: {e}. Trying LibreOffice...")
            finally:
                if word is not None:
                    word.Quit()
                try:
                    pythoncom.CoUninitialize()
                except Exception:
                    pass

        subprocess.run(
            ['libreoffice', '--headless', '--nologo', '--nofirststartwizard', '--convert-to', 'pdf', docx_path, '--outdir', out_path],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        if os.path.exists(pdf_path): 
            return pdf_path, "application/pdf"
            
    except subprocess.CalledProcessError as e:
        log_conversion_error(f"LibreOffice PDF conversion failed: {e}. Falling back to .docx.")
    except FileNotFoundError as e:
        log_conversion_error(f"LibreOffice not found: {e}. Falling back to .docx.")
    except Exception as e:
        log_conversion_error(f"Unexpected PDF conversion error: {e}. Falling back to .docx.")
        
    return docx_path, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def generate_toda_summary(summary: dict, settings: dict, template_path: str = "dashboard_template.docx", output_dir: str = "exports", return_format: str = "docx"):
    out_path = os.path.join(BASE_DIR, output_dir)
    if not os.path.exists(out_path):
        os.makedirs(out_path, exist_ok=True)

    actual_template_path = resolve_template_path(template_path)
    
    try:
        doc = Document(actual_template_path)
    except Exception as e:
        raise FileNotFoundError(f"Template not found at {actual_template_path}. Error: {e}")

    as_of_date = str(summary.get("as_of_date", datetime.now().strftime("%B %d, %Y")))
    year = summary.get("year", datetime.now().year)
    
    header_replacements = {
        "[AS_OF_DATE]": as_of_date,
        "{{AS_OF_DATE}}": as_of_date,
        "[TOTAL_TODA]": str(summary.get("total_toda", 0)),
        "{{TOTAL_TODA}}": str(summary.get("total_toda", 0)),
        "[GRAND_TOTAL]": str(summary.get("grand_total", 0)),
        "{{GRAND_TOTAL}}": str(summary.get("grand_total", 0)),
        "[GRAND_RENEWED]": str(summary.get("grand_renewed", 0)),
        "{{GRAND_RENEWED}}": str(summary.get("grand_renewed", 0)),
        "[CHAIRMAN_NAME]": (settings.get("committee_chair") or "RODRIGO A. CASTILLO").upper(),
        "{{CHAIRMAN_NAME}}": (settings.get("committee_chair") or "RODRIGO A. CASTILLO").upper()
    }

    # Replace headers in paragraphs
    for paragraph in doc.paragraphs:
        replace_text_in_paragraph(paragraph, header_replacements)

    # Find the row containing the [ROUTE_NAME] token
    marker_row = None
    marker_table = None
    for table in doc.tables:
        for row in table.rows:
            row_text = "".join(c.text for c in row.cells)
            if "[ROUTE_NAME]" in row_text or "{{ROUTE_NAME}}" in row_text:
                marker_row = row
                marker_table = table
                break
        if marker_row:
            break

    # Clone the row and insert the data
    if marker_table and marker_row:
        for i, r_data in enumerate(summary.get("rows", []), start=1):
            new_tr = copy.deepcopy(marker_row._tr)
            # FIX: Insert BEFORE the marker row so it stays above the "TOTAL" row
            marker_row._tr.addprevious(new_tr)
            new_row = _Row(new_tr, marker_table)
            
            row_reps = {
                "[ROW_NO]": str(i),
                "{{ROW_NO}}": str(i),
                "[ROUTE_NAME]": str(r_data.get("route", "")),
                "{{ROUTE_NAME}}": str(r_data.get("route", "")),
                "[ROUTE_TOTAL]": str(r_data.get("total", 0)),
                "{{ROUTE_TOTAL}}": str(r_data.get("total", 0)),
                "[ROUTE_RENEWED]": str(r_data.get("renewed", 0)),
                "{{ROUTE_RENEWED}}": str(r_data.get("renewed", 0))
            }
            
            for cell in new_row.cells:
                for paragraph in cell.paragraphs:
                    replace_text_in_paragraph(paragraph, row_reps)

        # Delete the original placeholder row
        marker_table._tbl.remove(marker_row._tr)
        
    # Final pass to catch [GRAND_TOTAL] and other header replacements inside the table
    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                for paragraph in cell.paragraphs:
                    replace_text_in_paragraph(paragraph, header_replacements)

    replace_in_headers_and_footers(doc, header_replacements)

    base_filename = f"TOTAL RENEWAL {year}"
    docx_path = os.path.abspath(os.path.join(out_path, f"{base_filename}.docx"))
    doc.save(docx_path)

    if return_format == "docx":
        return docx_path, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

    pdf_path = os.path.abspath(os.path.join(out_path, f"{base_filename}.pdf"))
    # Remove any PDF from an earlier run first, so a failed conversion never
    # returns a stale document from the previous template or dataset.
    if os.path.exists(pdf_path):
        try:
            os.remove(pdf_path)
        except OSError:
            pass
    
    # PDF Conversion fallback matching MTOP
    try:
        if platform.system() == "Windows":
            word = None
            try:
                import pythoncom
                import win32com.client
                pythoncom.CoInitialize() 
                word = win32com.client.DispatchEx("Word.Application")
                word.Visible = False
                word.DisplayAlerts = 0
                doc_obj = word.Documents.Open(docx_path, ReadOnly=True)
                doc_obj.SaveAs(pdf_path, FileFormat=17)
                doc_obj.Close()
                if os.path.exists(pdf_path): return pdf_path, "application/pdf"
            except Exception as e:
                log_conversion_error(f"Windows COM PDF conversion failed: {e}. Trying LibreOffice...")
            finally:
                if word is not None:
                    word.Quit()
                try:
                    pythoncom.CoUninitialize()
                except Exception:
                    pass

        subprocess.run(
            ['libreoffice', '--headless', '--nologo', '--nofirststartwizard', '--convert-to', 'pdf', docx_path, '--outdir', out_path],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        if os.path.exists(pdf_path): 
            return pdf_path, "application/pdf"
            
    except subprocess.CalledProcessError as e:
        log_conversion_error(f"LibreOffice PDF conversion failed: {e}. Falling back to .docx.")
    except FileNotFoundError as e:
        log_conversion_error(f"LibreOffice not found: {e}. Falling back to .docx.")
    except Exception as e:
        log_conversion_error(f"Unexpected PDF conversion error: {e}. Falling back to .docx.")
        
    return docx_path, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"