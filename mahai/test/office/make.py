# Makes the Excel, Word and PowerPoint files for office.test.mjs. Needs openpyxl, python-docx and python-pptx.
import sys, re, zipfile, shutil, datetime
from openpyxl import Workbook
from docx import Document
from pptx import Presentation
out = sys.argv[1]
wb = Workbook(); s = wb.active; s.title = 'Sales 2026'
s.append(['Product', 'Price', 'Sold', 'Total', 'With tax', 'Date'])
for i in range(2, 12):
    s.append([f'Item {i}', 10.5 + i, 100 * i, f'=B{i}*C{i}', f'=D{i}*1.2375', datetime.date(2026, 1, i)])
s['D6'] = 5000                       # typed between formulas
s['D9'] = '=B9*C8'                   # does not follow the pattern
s['C4'] = '400'                      # a number as text
s['B12'] = 'Total'; s['D12'] = '=SUM(D2:D9)'; s['E12'] = '=SUM(E2:E11)'
s['G2'] = '=[1]Rates!B2'
s['H2'] = '#REF!'; s['H2'].data_type = 'e'
s.row_dimensions[7].hidden = True; s.column_dimensions['F'].hidden = True
q = wb.create_sheet('Quarters')      # nothing wrong here
q.append(['', 2024, 2025, 2026, 'Sum'])
for i in range(2, 5): q.append([f'Region {i}', 100 + i, 200 + i, 300 + i, f'=SUM(B{i}:D{i})'])
q.append(['All', '=SUM(B2:B4)', '=SUM(C2:C4)', '=SUM(D2:D4)', '=SUM(E2:E4)'])
h = wb.create_sheet('Old'); h['A1'] = 1; h.sheet_state = 'hidden'
wb.save(out + '/tmp.xlsx')
# openpyxl leaves no results and no shared formulas; Excel does. Put some in.
with zipfile.ZipFile(out + '/tmp.xlsx') as a, zipfile.ZipFile(out + '/Sales.xlsx', 'w', zipfile.ZIP_DEFLATED) as b:
    for n in a.namelist():
        d = a.read(n)
        if n == 'xl/worksheets/sheet1.xml':
            t = d.decode()
            t = re.sub(r'<c r="D(\d+)"([^>]*)><f>([^<]*)</f><v ?/?>(</v>)?', lambda m: f'<c r="D{m[1]}"{m[2]}><f>{m[3]}</f><v>1000</v>', t)
            t = t.replace('<f>D2*1.2375</f>', '<f t="shared" ref="E2:E11" si="0">D2*1.2375</f>')
            for i in range(3, 12): t = t.replace(f'<f>D{i}*1.2375</f>', '<f t="shared" si="0"/>')
            d = t.encode()
        b.writestr(n, d)
import os; os.remove(out + '/tmp.xlsx')
d = Document(); d.add_heading('Contract', 0); d.add_paragraph('The supplier shall deliver by Friday.'); t = d.add_table(1, 2); t.cell(0, 0).text = 'Price'; t.cell(0, 1).text = '4 000'; d.save(out + '/Contract.docx')
p = Presentation()
for title, body in (('Results', 'Sales up\nCosts down'), ('Plans', 'Two new shops')):
    x = p.slides.add_slide(p.slide_layouts[1]); x.shapes.title.text = title; x.placeholders[1].text = body
p.slides[0].notes_slide.notes_text_frame.text = 'Smile here'; p.save(out + '/Board.pptx')
