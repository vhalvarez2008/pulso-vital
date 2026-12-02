'use strict';

function programmeReportPdf(ReportPDF, article) {
  const doc = new ReportPDF({format: 'a4', unit: 'mm', compress: true, putOnlyUsedFonts: true});
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const margin = 17;
  const green = '#244f40';
  const chartColors = ['#2d7a5d', '#3f69a5', '#91551e', '#7956a8'];
  let y;

  function header() {
    doc.setFillColor(green);
    doc.rect(0, 0, width, 17, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor('#ffffff');
    doc.text('PULSO VITAL', margin, 11);
    y = 27;
  }

  function space(needed) {
    if (y + needed > height - 19) {
      doc.addPage();
      header();
    }
  }

  function text(value, {size = 10, color = '#253b32', bold = false, indent = 0, after = 2, keep = 0} = {}) {
    if (!value.trim()) return;
    const lineHeight = size * 0.46;
    function style() {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(size);
      doc.setTextColor(color);
    }
    style();
    const lines = doc.splitTextToSize(value, width - 2 * margin - indent);
    space(lineHeight + keep);
    for (const line of lines) {
      space(lineHeight);
      style();
      doc.text(line, margin + indent, y);
      y += lineHeight;
    }
    y += after;
  }

  function trendChart(svg) {
    const [, , viewWidth, viewHeight] = svg.getAttribute('viewBox').split(' ').map(Number);
    const scale = (width - 2 * margin) / viewWidth;
    const chartHeight = viewHeight * scale;
    space(chartHeight);
    const x = value => margin + value * scale;
    const chartY = value => y + value * scale;
    for (const node of svg.children) {
      const tag = node.tagName.toLowerCase();
      const attr = name => node.getAttribute(name);
      const value = name => Number(attr(name));
      if (tag === 'text') {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(value('font-size') * scale / 0.352778);
        doc.setTextColor('#253b32');
        doc.text(node.textContent, x(value('x')), chartY(value('y')), {
          align: attr('text-anchor') === 'middle' ? 'center' : 'left'
        });
      } else if (tag === 'circle') {
        doc.setFillColor(attr('fill'));
        doc.circle(x(value('cx')), chartY(value('cy')), value('r') * scale, 'F');
      } else if (tag === 'line' || tag === 'polyline') {
        doc.setDrawColor(attr('stroke'));
        doc.setLineWidth(value('stroke-width') * scale);
        const dash = attr('stroke-dasharray');
        doc.setLineDashPattern(dash ? dash.split(' ').map(part => Number(part) * scale) : [], 0);
        const points = tag==='line'
          ? [[value('x1'),value('y1')],[value('x2'),value('y2')]]
          : attr('points').split(' ').filter(Boolean).map(point=>point.split(',').map(Number));
        points.slice(1).forEach(([px,py],i)=>doc.line(x(points[i][0]),chartY(points[i][1]),x(px),chartY(py)));
      }
    }
    doc.setLineDashPattern([], 0);
    y += chartHeight + 3;
  }

  function walk(element, indent = 0) {
    if (element.tagName.toLowerCase() === 'svg' && element.hasAttribute('data-report-trend')) {
      trendChart(element);
      return;
    }
    const value = element.textContent.trim();
    if (!value) return;
    switch (element.tagName) {
      case 'H2':
        text(value.replace(/^Pulso Vital · /, ''), {size: 21, bold: true, color: green, after: 4, keep: 12});
        break;
      case 'H3':
        y += 2;
        text(value, {size: 13, bold: true, color: green, keep: 10});
        break;
      case 'H4':
        text(value, {size: 11, bold: true, indent, keep: 7});
        break;
      case 'P':
        text(value, {indent});
        break;
      case 'A':
        text(value + ' · ' + (element.getAttribute('href') || ''), {indent, color: green});
        break;
      case 'LI': {
        const list = child => ['UL', 'OL'].includes(child.tagName);
        const ownText = Array.from(element.childNodes)
          .filter(child => !list(child)).map(child => child.textContent).join('').replace(/\s+/g, ' ').trim();
        text('• ' + ownText, {indent: indent + 3, after: 1});
        Array.from(element.children).filter(list).forEach(child => walk(child, indent + 5));
        break;
      }
      case 'OL':
        if (element.classList.contains('programme-chart')) {
          Array.from(element.children).forEach((row, index) => {
            space(23);
            text(row.querySelector('strong').textContent, {bold: true, keep: 12, after: 1});
            const bar = row.querySelector('.programme-bar span');
            if (bar) {
              const track = width - 2 * margin;
              const fraction = Math.min(100, Math.max(0, parseFloat(bar.style.width) || 0)) / 100;
              doc.setFillColor('#dfe8de');
              doc.rect(margin, y, track, 3, 'F');
              doc.setFillColor(chartColors[index % chartColors.length]);
              if (fraction) doc.rect(margin, y, track * fraction, 3, 'F');
              y += 7;
            }
            text(row.querySelector('p').textContent, {indent: 0, after: 4});
          });
          break;
        }
        // A regular ordered list uses the same indentation as an unordered list.
      default:
        Array.from(element.children).forEach(child => walk(child, indent));
    }
  }

  header();
  walk(article);
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setDrawColor('#c8d7cb');
    doc.setLineWidth(0.25);
    doc.line(margin, height - 15, width - margin, height - 15);
    doc.setTextColor('#506960');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text('Pulso Vital · Informe personal', margin, height - 9);
    doc.text(`Página ${page} de ${pages}`, width - margin, height - 9, {align: 'right'});
  }
  return doc;
}
