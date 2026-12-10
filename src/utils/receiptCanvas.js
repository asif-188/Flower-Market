/**
 * generateBuyerReceiptCanvas
 * Draws a flower-market receipt matching the letterhead layout:
 *   - Motto line(s) at top-center
 *   - Large bold shop name (center)
 *   - Shop type / address / phone(s) (center)
 *   - Customer, date, items, summary
 */
export function parseMottoLines(motto) {
    if (!motto) return [];
    const str = String(motto).trim();
    if (!str) return [];
    if (str.includes('\n')) {
        return str.split('\n').map(s => s.trim()).filter(Boolean);
    }
    const parts = str.split(/\s+(?=(?:ஸ்ரீ|SRI|Sri))/i).map(s => s.trim()).filter(Boolean);
    if (parts.length > 1) {
        return parts;
    }
    return [str];
}

export function getShopPhones(bizInfo = {}) {
    const p1 = String(bizInfo?.phone1 || '').trim();
    const p2 = String(bizInfo?.phone2 || '').trim();
    const phones = [];
    if (p1) phones.push(p1);
    if (p2 && p2 !== p1) phones.push(p2);
    return phones;
}

export function getCellLabel(lang = 'en') {
    return lang === 'ta' ? 'செல்' : 'CELL';
}

export function formatShopPhonesLine(bizInfo = {}, lang = 'en', separator = '  |  ') {
    const phones = getShopPhones(bizInfo);
    if (phones.length === 0) return '';
    const lbl = getCellLabel(lang);
    return phones.map(p => `${lbl} : ${p}`).join(separator);
}

export function formatWhatsAppShopHeader(bizInfo = {}, lang = 'en') {
    const name = String(bizInfo?.name || '').trim();
    const name2 = String(bizInfo?.name2 || '').trim();
    const phonesLine = formatShopPhonesLine(bizInfo, lang, '  |  ');
    const lines = [];
    if (name) lines.push(`🌹 *${name}* 🌹`);
    if (name2) lines.push(`*${name2}*`);
    if (phonesLine) lines.push(`📞 ${phonesLine}`);
    return lines.length > 0 ? lines.join('\n') + '\n' : '';
}

function getResolvedTenantId(bizInfo = {}) {
    return String(
        bizInfo?.tenantId ||
        bizInfo?.username ||
        (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('fm_tenantId') : '') ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('fm_tenantId') : '') ||
        ''
    ).trim().toLowerCase();
}

export function isPrpTenant(bizInfo = {}) {
    const tid = getResolvedTenantId(bizInfo);
    const shopName = String(bizInfo?.name || bizInfo?.shopName || '').trim().toLowerCase();
    return tid === 'prp' || tid.startsWith('prp_') || tid.startsWith('prp.') || /^prp(\b|\s|$)/i.test(shopName);
}

export function isMsvgTenant(bizInfo = {}) {
    if (isPrpTenant(bizInfo)) return false;
    const tid = getResolvedTenantId(bizInfo);
    const shopName = String(bizInfo?.name || bizInfo?.shopName || '').trim().toLowerCase();
    return tid === 'msvg' || tid.startsWith('msvg_') || shopName === 'msvg';
}

export function getTenantEmblems(bizInfo = {}) {
    const origin = (typeof window !== 'undefined' && window.location?.origin) ? window.location.origin : '';
    if (isPrpTenant(bizInfo)) {
        return {
            hasEmblems: true,
            leftUrl: `${origin}/prp-emblem.png?v=1`,
            rightUrl: `${origin}/prp-right-emblem.png?v=1`,
        };
    }
    if (isMsvgTenant(bizInfo)) {
        return {
            hasEmblems: true,
            leftUrl: `${origin}/msvg-emblem.png?v=3`,
            rightUrl: `${origin}/msvg-right-emblem.png?v=1`,
        };
    }
    return { hasEmblems: false, leftUrl: '', rightUrl: '' };
}

export function getMsvgEmblemUrl() {
    if (typeof window !== 'undefined' && window.location?.origin) {
        return `${window.location.origin}/msvg-emblem.png?v=3`;
    }
    return '/msvg-emblem.png?v=3';
}

export function getMsvgRightEmblemUrl() {
    if (typeof window !== 'undefined' && window.location?.origin) {
        return `${window.location.origin}/msvg-right-emblem.png?v=1`;
    }
    return '/msvg-right-emblem.png?v=1';
}

function loadImageCached(cacheKey, url) {
    if (typeof Image === 'undefined') return Promise.resolve(null);
    if (!loadImageCached[cacheKey]) {
        loadImageCached[cacheKey] = new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = () => {
                loadImageCached[cacheKey] = null;
                resolve(null);
            };
            img.src = url;
        });
    }
    return loadImageCached[cacheKey];
}

export async function loadTenantEmblemImages(bizInfo = {}) {
    const { hasEmblems, leftUrl, rightUrl } = getTenantEmblems(bizInfo);
    if (!hasEmblems) return [null, null];
    return Promise.all([
        loadImageCached(`left:${leftUrl}`, leftUrl),
        loadImageCached(`right:${rightUrl}`, rightUrl),
    ]);
}

export function loadMsvgEmblemImage() {
    return loadImageCached('_left', getMsvgEmblemUrl());
}

export function loadMsvgRightEmblemImage() {
    return loadImageCached('_right', getMsvgRightEmblemUrl());
}

function drawEmblemTopLeft(ctx, img, x, y, maxH) {
    if (!img || !img.width || !img.height) return;
    const drawH = Math.max(40, maxH);
    const drawW = drawH * (img.width / img.height);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, x, y, drawW, drawH);
    ctx.restore();
}

function drawEmblemTopRight(ctx, img, rightEdgeX, y, maxH) {
    if (!img || !img.width || !img.height) return;
    const drawH = Math.max(40, maxH);
    const drawW = drawH * (img.width / img.height);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, rightEdgeX - drawW, y, drawW, drawH);
    ctx.restore();
}

export async function generateBuyerReceiptCanvas({
    buyer,
    salesItems    = [],
    salesTotal    = 0,
    paymentsTotal = 0,
    cashLess      = 0,
    prevBalance   = 0,
    dateLabel     = '',
    notes         = '',
    note          = '',
    bizInfo       = {},
    labels        = {}, // Translation labels
    lang          = 'en',
}) {
    const isTa = lang === 'ta';
    const {
        date = isTa ? 'தேதி' : 'Date',
        nameLabel = isTa ? 'பெயர்' : 'Name',
        oldBalance = isTa ? 'முன் பாக்கி' : 'Old Balance',
        cashRec = isTa ? 'வரவு' : 'Cash Rec',
        cashLess: cashLessLabel = isTa ? 'கழி' : 'Cash Less',
        balance = isTa ? 'பாக்கி' : 'Balance',
        particulars = isTa ? 'விபரம்' : 'Particulars',
        weight = isTa ? 'எடை' : 'Weight',
        rate = isTa ? 'விலை' : 'Rate',
        total = isTa ? 'தொகை' : 'Total',
        grandTotalLabel = isTa ? 'மொத்த பாக்கி' : 'Final Balance',
        sNo = isTa ? 'வ.எண்' : 'S.No',
        salesLabel = isTa ? 'விற்பனை' : 'SALES',
        totalSalesLabel = isTa ? 'மொத்த விற்பனை' : 'Total Sales',
        thankYou = isTa ? '🌹 நன்றி 🌹' : '🌹 Thank You 🌹',
    } = labels;

    const W       = 800;
    const PAD     = 50;
    const LINE_H  = 40;

    const motto   = String(bizInfo?.motto || '').trim();
    const name    = String(bizInfo?.name || '').trim();
    const name2   = String(bizInfo?.name2 || '').trim();
    const type    = String(bizInfo?.type || '').trim();
    const address = String(bizInfo?.address || '').trim();
    const phones  = getShopPhones(bizInfo);
    const cellLbl = getCellLabel(lang);

    const fmtNum = (n, dec = 0) =>
        new Intl.NumberFormat('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(n || 0);

    const runningBalance = prevBalance - paymentsTotal - cashLess;
    const absGrandTotal  = runningBalance + salesTotal;

    const noteText = (notes || note || '').trim();
    const noteExtraH = noteText ? 50 : 0;

    const mottoLines = motto ? parseMottoLines(motto) : [];
    const mottoH = mottoLines.length > 0 ? (mottoLines.length * 30 + 10) : 0;

    const [emblemImg, rightEmblemImg] = await loadTenantEmblemImages(bizInfo);
    const hasShopBox = Boolean(name || name2 || type || address || phones.length > 0 || emblemImg || rightEmblemImg);
    let boxH = 0;
    if (hasShopBox) {
        boxH = 20;
        if (name) boxH += 85;
        if (name2) boxH += 44;
        if (type) boxH += 36;
        if (address) boxH += 30;
        if (phones.length > 0) boxH += 34;
        boxH = Math.max(emblemImg ? 130 : 70, boxH);
    }

    // ── Calculate Height ──
    const rowsCount = salesItems.length;
    const H = PAD + mottoH + boxH + 45 + 160 + 45 + (rowsCount * LINE_H) + 70 + 85 + noteExtraH + 55;

    const DPI     = 2;
    const canvas  = document.createElement('canvas');
    canvas.width  = W * DPI;
    canvas.height = H * DPI;
    const ctx     = canvas.getContext('2d');
    ctx.scale(DPI, DPI);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    const drawText = (str, x, y, { size = 22, weight = 'normal', align = 'left', color = '#000', maxWidth, wrapWidth, lineHeight = 32 } = {}) => {
        ctx.font         = `${weight} ${size}px sans-serif`;
        ctx.fillStyle    = color;
        ctx.textAlign    = align;
        ctx.textBaseline = 'middle';
        if (wrapWidth) {
            const words = (str || '').split(' ');
            let line = '';
            let currentY = y;
            for (let i = 0; i < words.length; i++) {
                const testLine = line + words[i] + ' ';
                const testWidth = ctx.measureText(testLine).width;
                if (testWidth > wrapWidth && i > 0) {
                    ctx.fillText(line.trim(), x, currentY, wrapWidth);
                    line = words[i] + ' ';
                    currentY += lineHeight;
                } else {
                    line = testLine;
                }
            }
            ctx.fillText(line.trim(), x, currentY, wrapWidth);
        } else if (maxWidth) {
            ctx.fillText(str || '', x, y, maxWidth);
        } else {
            ctx.fillText(str || '', x, y);
        }
    };

    const rect = (x, y, w, h) => {
        ctx.strokeStyle = '#000';
        ctx.lineWidth   = 1.5;
        ctx.strokeRect(x, y, w, h);
    };

    let y = PAD;

    // 1. Mottos
    if (mottoLines.length > 0) {
        mottoLines.forEach(line => {
            drawText(line, W/2, y, { size: 22, weight: '700', align: 'center' });
            y += 30;
        });
        y += 10;
    }

    // 2. Shop Info Box
    if (hasShopBox) {
        const boxY = y;
        rect(PAD, boxY, W - PAD*2, boxH);
        if (emblemImg) {
            drawEmblemTopLeft(ctx, emblemImg, PAD + 14, boxY + 10, Math.min(boxH - 20, 125));
        }
        if (rightEmblemImg) {
            drawEmblemTopRight(ctx, rightEmblemImg, W - PAD - 14, boxY + 10, Math.min(boxH - 20, 110));
        }
        const textMaxW = W - PAD*2 - ((emblemImg || rightEmblemImg) ? 240 : 30);
        let curY = boxY + 15;
        if (name) {
            ctx.font = '900 72px serif';
            ctx.fillStyle = '#000';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(name, W/2, curY + 40, textMaxW);
            curY += 85;
        }
        if (name2) {
            ctx.font = '800 32px serif';
            ctx.fillStyle = '#000';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(name2, W/2, curY + 18, textMaxW);
            curY += 44;
        }
        if (type) {
            drawText(type, W/2, curY + 14, { size: 26, weight: '700', align: 'center', maxWidth: textMaxW });
            curY += 36;
        }
        if (address) {
            drawText(address, W/2, curY + 12, { size: 20, align: 'center', maxWidth: textMaxW });
            curY += 30;
        }
        if (phones.length === 1) {
            drawText(`${cellLbl} : ${phones[0]}`, W/2, curY + 14, { size: 22, weight: '700', align: 'center' });
        } else if (phones.length === 2) {
            drawText(`${cellLbl} : ${phones[0]}           ${cellLbl} : ${phones[1]}`, W/2, curY + 14, { size: 22, weight: '700', align: 'center' });
        }
        y += boxH;
    }

    // 3. Sales | Date Row
    rect(PAD, y, W - PAD*2, 45);
    drawText(salesLabel, PAD + 10, y + 22, { size: 22, weight: '800' });
    drawText(`${date} : ${dateLabel}`, W - PAD - 10, y + 22, { size: 22, weight: '800', align: 'right' });
    y += 45;

    // 4. Customer & Balance Box
    const infoH = 160; // Increased for 4 rows
    rect(PAD, y, W - PAD*2, infoH);
    // Left: Code / Name
    drawText(`${isTa ? 'குறியீடு' : 'CODE'} : ${buyer.displayId || '---'}`, PAD + 15, y + 45, { size: 26, weight: '800' });
    drawText(`${nameLabel} : ${(buyer.name || '---').toUpperCase()}`, PAD + 15, y + 95, { size: 26, weight: '800', wrapWidth: 390, lineHeight: 32 });
    
    // Right: Balance Grid (4 Rows)
    const balW = 280;
    const balX = W - PAD - balW;
    const labelW = 160; // Internal split
    
    // Outer Border Line
    ctx.beginPath(); ctx.moveTo(balX, y); ctx.lineTo(balX, y + infoH); ctx.stroke();
    // Inner Vertical Line
    ctx.beginPath(); ctx.moveTo(balX + labelW, y); ctx.lineTo(balX + labelW, y + infoH); ctx.stroke();
    
    const drawBalRow = (ly, label, value, isLast = false, valueColor = '#000') => {
        drawText(label, balX + 10, ly + 20, { size: 18, align: 'left' });
        drawText(fmtNum(value), W - PAD - 10, ly + 20, { size: 20, weight: '800', align: 'right', color: valueColor });
        if (!isLast) { ctx.beginPath(); ctx.moveTo(balX, ly + 40); ctx.lineTo(W - PAD, ly + 40); ctx.stroke(); }
    };
    drawBalRow(y,       oldBalance, prevBalance);
    drawBalRow(y + 40,  cashRec,          paymentsTotal, false, '#15803d');
    drawBalRow(y + 80,  cashLessLabel,           cashLess, false, '#b91c1c');
    drawBalRow(y + 120, balance,        (prevBalance - paymentsTotal - cashLess), true);
    y += infoH;

    // 5. Items Table
    const colW = [85, 235, 100, 120, 160];
    const cols = [PAD, PAD + colW[0], PAD + colW[0] + colW[1], PAD + colW[0] + colW[1] + colW[2], PAD + colW[0] + colW[1] + colW[2] + colW[3]];
    
    // Header
    rect(PAD, y, W - PAD*2, 45);
    const headerLabels = [sNo, particulars, weight, rate, total];
    headerLabels.forEach((lab, i) => {
        let textX = cols[i];
        let align = 'center';
        
        if (i === 1) { textX = cols[i] + 10; align = 'left'; }
        else if (i === 0) { textX = cols[0] + colW[0]/2; }
        else if (i === 2) { textX = cols[2] + colW[2]/2; }
        else if (i === 3) { textX = cols[3] + colW[3]/2; }
        else if (i === 4) { textX = W - PAD - 10; align = 'right'; }
        
        drawText(lab, textX, y + 22, { size: 20, weight: '800', align });
        if (i > 0) { ctx.beginPath(); ctx.moveTo(cols[i], y); ctx.lineTo(cols[i], y + 45); ctx.stroke(); }
    });
    y += 45;

    // Data Rows
    const tableStartY = y;
    for (let i = 0; i < rowsCount; i++) {
        const item = salesItems[i];
        const rowY = y + 20;
        if (item) {
            const fName = lang === 'ta' ? (item.flowerTypeTa || item.flowerType) : item.flowerType;
            drawText(String(i + 1), cols[0] + colW[0]/2, rowY, { size: 20, align: 'center' });
            drawText(fName || '', cols[1] + 10, rowY, { size: 22, weight: '600' });
            drawText(parseFloat(item.quantity).toFixed(2), cols[2] + colW[2]/2, rowY, { size: 20, align: 'center' });
            drawText(fmtNum(item.price), cols[3] + colW[3]/2, rowY, { size: 20, align: 'center' });
            drawText(fmtNum(item.total), W - PAD - 10, rowY, { size: 22, weight: '800', align: 'right' });
        }
        y += LINE_H;
        
        // Horizontal line for each flower row
        ctx.beginPath();
        ctx.setLineDash([]);
        ctx.moveTo(PAD, y);
        ctx.lineTo(W - PAD, y);
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 0.5; // Thin line for rows
        ctx.stroke();
    }

    // Draw vertical grid lines for the full table height
    ctx.lineWidth = 1.0;
    ctx.setLineDash([]);
    ctx.strokeStyle = '#000';
    [cols[1], cols[2], cols[3], cols[4]].forEach(x => {
        ctx.beginPath();
        ctx.moveTo(x, tableStartY - 45); // Start from header top
        ctx.lineTo(x, y);
        ctx.stroke();
    });

    // Outer border for the entire data area
    rect(PAD, tableStartY, W - PAD*2, y - tableStartY);

    // 5b. Total Sales
    ctx.lineWidth = 1.5;
    rect(PAD, y, W - PAD*2, 50);
    drawText(labels.totalSalesLabel || 'Total Sales', PAD + 20, y + 25, { size: 24, weight: '800' });
    drawText(fmtNum(salesTotal), W - PAD - 20, y + 25, { size: 28, weight: '800', align: 'right', color: '#b91c1c' });
    y += 70;

    // 6. Grand Total (Bakki)
    ctx.lineWidth = 3.0;
    rect(PAD, y, W - PAD*2, 70);
    drawText(grandTotalLabel, PAD + 20, y + 35, { size: 28, weight: '900' });
    drawText(`₹${fmtNum(absGrandTotal, 2)}`, W - PAD - 20, y + 35, { size: 36, weight: '900', align: 'right' });
    y += 85;
    ctx.lineWidth = 1.5;

    // 6b. Notes (if present, rendered below Bakki)
    if (noteText) {
        const noteLabelText = lang === 'ta' ? 'குறிப்பு' : 'Note';
        drawText(`${noteLabelText} : ${noteText}`, PAD + 10, y + 15, {
            size: 22,
            weight: '700',
            align: 'left',
            color: '#1e293b',
            wrapWidth: W - PAD * 2 - 20,
            lineHeight: 28
        });
        y += 45;
    }

    y += 15;
    drawText(thankYou, W/2, y, { size: 28, align: 'center' });

    return new Promise((resolve) => {
        canvas.toBlob((blob) => {
            resolve({ blob, url: URL.createObjectURL(blob) });
        }, 'image/png');
    });
}

/**
 * generateLedgerCanvas
 * Draws a detailed "Statement" style ledger matching the printout:
 * Columns: DATE | PARTICULARS | WEIGHT | RATE | TOTAL | CASH REC | CASH LESS
 */
export async function generateLedgerCanvas({
    buyer,
    ledgerRows     = [], // { date, particulars, weight, rate, total, cashRec, cashLess }
    summary        = {}, // { sales, paid, less }
    openingBalance = 0,
    bizInfo        = {},
    labels         = {},
    lang           = 'en',
    multiPage      = false,
    startDate      = '',
}) {
    const isTa = lang === 'ta';
    const {
        date        = isTa ? 'தேதி' : 'DATE',
        particulars = isTa ? 'விபரம்' : 'PARTICULARS',
        weight      = isTa ? 'எடை' : 'WEIGHT',
        rate        = isTa ? 'விலை' : 'RATE',
        total       = isTa ? 'தொகை' : 'TOTAL',
        cashRec     = isTa ? 'வரவு' : 'CASH REC',
        cashLess    = isTa ? 'கழி' : 'CASH LESS',
        openingBalLabel = isTa ? 'ஆரம்ப நிலுவை' : 'Opening Balance',
        statementTitle  = isTa ? 'கணக்கு அறிக்கை' : 'STATEMENT',
        customerNoLabel = isTa ? 'வாடிக்கையாளர் எண்' : 'Customer No',
        nameLabel       = isTa ? 'பெயர்' : 'Name',
        totalSalesLabel = isTa ? 'மொத்த விற்பனை :' : 'Total Sales :',
        cashRecLabel    = isTa ? 'வரவு :' : 'Cash Rec :',
        cashLessLabel   = isTa ? 'கழி :' : 'Cash Less :',
        finalBalLabel   = isTa ? 'இறுதி பாக்கி :' : 'Final Balance :',
        thankYou   = isTa ? '🌹 நன்றி! 🌹' : '🌹 Thank you! 🌹',
        sNoLabel   = isTa ? 'வ.எண்' : 'S.No',
        dateLabel  = '',

    } = labels;

    const W      = 950;
    const PAD    = 50;
    const LINE_H = 48;

    const motto   = String(bizInfo?.motto || '').trim();
    const name    = String(bizInfo?.name || '').trim();
    const name2   = String(bizInfo?.name2 || '').trim();
    const type    = String(bizInfo?.type || '').trim();
    const address = String(bizInfo?.address || '').trim();
    const phones  = getShopPhones(bizInfo);
    const cellLbl = getCellLabel(lang);
    const mottoLines = motto ? parseMottoLines(motto) : [];
    const [emblemImg, rightEmblemImg] = await loadTenantEmblemImages(bizInfo);

    // Compute exact header height so single-page & multi-page layouts align cleanly
    let headerStartOffset = 30;
    if (mottoLines.length > 0) headerStartOffset += mottoLines.length * 26 + 8;
    if (name) headerStartOffset += 45;
    if (name2) headerStartOffset += 34;
    if (type) headerStartOffset += 28;
    if (address) headerStartOffset += 32;
    if (emblemImg) headerStartOffset = Math.max(headerStartOffset, 145);
    if (phones.length > 0) headerStartOffset += 18 + 22 + 24;
    else if (name || name2 || type || address || emblemImg) headerStartOffset += 16;
    headerStartOffset += 40 + 28; // statementTitle + customerNo/date row

    const fmtNum = (n, dec = 0) =>
        new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(n || 0);

    const colWidths = [135, 220, 85, 75, 105, 115, 115];
    const colStarts = [
        PAD, 
        PAD + colWidths[0], 
        PAD + colWidths[0] + colWidths[1], 
        PAD + colWidths[0] + colWidths[1] + colWidths[2], 
        PAD + colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3], 
        PAD + colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3] + colWidths[4], 
        PAD + colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3] + colWidths[4] + colWidths[5]
    ];
    const colHeaders = [date, particulars, weight, rate, total, cashRec, cashLess];

    if (multiPage) {
        const PAGE_H = 1344;
        const BOTTOM_MARGIN = 60;
        const LIMIT_H = PAGE_H - BOTTOM_MARGIN; // 1284
        
        // Calculate dynamic tableStartY
        const dummyCanvas = document.createElement('canvas');
        dummyCanvas.width = W;
        const dummyCtx = dummyCanvas.getContext('2d');
        dummyCtx.font = '700 22px sans-serif';
        const nameStr = `${nameLabel} : ${buyer.name || '---'}`;
        const nameWidth = dummyCtx.measureText(nameStr).width;
        const isNameWrapped = nameWidth > (W - PAD*2 - 20);
        const firstPageTableStartY = headerStartOffset + (isNameWrapped ? 58 : 30) + 3 + 2;

        const displayStartDate = startDate ? startDate.split('-').reverse().join('/') : '';
        const allRows = [
            { date: displayStartDate, particulars: openingBalLabel, weight: '0.00', rate: '0', total: openingBalance, cashRec: 0, cashLess: 0, isOpening: true },
            ...ledgerRows
        ];

        const pagesLayout = [];
        let currentItemIndex = 0;
        const totalItems = allRows.length;

        while (currentItemIndex < totalItems) {
            const isFirstPage = pagesLayout.length === 0;
            const remainingCount = totalItems - currentItemIndex;
            
            const headerH = isFirstPage ? (firstPageTableStartY + 40) : 140;
            const rowsH = remainingCount * LINE_H;
            const footerH = 250; // summary box + footer space
            const totalNeeded = headerH + rowsH + footerH;
            
            if (totalNeeded <= LIMIT_H) {
                // Fits on this page and it is the last page
                pagesLayout.push({
                    isFirst: isFirstPage,
                    isLast: true,
                    startIndex: currentItemIndex,
                    endIndex: totalItems
                });
                break;
            } else {
                // Does not fit on this page, so split it
                const availableH = LIMIT_H - headerH;
                let fitCount = Math.floor(availableH / LINE_H);
                if (fitCount <= 0) fitCount = 1; // safety fallback
                
                let drawCount = fitCount;
                if (remainingCount <= fitCount) {
                    drawCount = remainingCount - 1;
                    if (drawCount <= 0) drawCount = 1; // safety fallback
                }
                
                pagesLayout.push({
                    isFirst: isFirstPage,
                    isLast: false,
                    startIndex: currentItemIndex,
                    endIndex: currentItemIndex + drawCount
                });
                currentItemIndex += drawCount;
            }
        }

        // Draw each page
        const pagePromises = pagesLayout.map((pLayout, pageIdx) => {
            return new Promise((resolve) => {
                const DPI = 2;
                const canvas = document.createElement('canvas');
                canvas.width = W * DPI;
                canvas.height = PAGE_H * DPI;
                const ctx = canvas.getContext('2d');
                ctx.scale(DPI, DPI);
                
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, W, PAGE_H);

                const drawText = (str, x, y, { size = 20, weight = 'normal', align = 'left', color = '#000', maxWidth, wrapWidth, lineHeight = 28 } = {}) => {
                    ctx.font         = `${weight} ${size}px sans-serif`;
                    ctx.fillStyle    = color;
                    ctx.textAlign    = align;
                    ctx.textBaseline = 'middle';
                    if (wrapWidth) {
                        const words = (str || '').split(' ');
                        let line = '';
                        let currentY = y;
                        for (let i = 0; i < words.length; i++) {
                            const testLine = line + words[i] + ' ';
                            const testWidth = ctx.measureText(testLine).width;
                            if (testWidth > wrapWidth && i > 0) {
                                ctx.fillText(line.trim(), x, currentY, wrapWidth);
                                line = words[i] + ' ';
                                currentY += lineHeight;
                            } else {
                                line = testLine;
                            }
                        }
                        ctx.fillText(line.trim(), x, currentY, wrapWidth);
                    } else if (maxWidth) {
                        ctx.fillText(str || '', x, y, maxWidth);
                    } else {
                        ctx.fillText(str || '', x, y);
                    }
                };

                const rect = (rx, ry, rw, rh) => {
                    ctx.strokeStyle = '#000';
                    ctx.lineWidth   = 1.5;
                    ctx.strokeRect(rx, ry, rw, rh);
                };

                const drawRow = (rowY, dataRow, isOpening = false) => {
                    const { date: rDate, particulars: rParts, weight: rW, rate: rR, total: rT, cashRec: rCR, cashLess: rCL } = dataRow;
                    const formattedDate = (rDate && rDate.includes('-') && rDate.split('-')[0].length === 4)
                        ? rDate.split('-').reverse().join('-')
                        : rDate;
                    const vals = [formattedDate, rParts, rW, rR, rT, rCR, rCL];
                    vals.forEach((v, i) => {
                        let x = colStarts[i] + 10;
                        let align = 'left';
                        if (i >= 2) { x = colStarts[i] + colWidths[i] - 10; align = 'right'; }
                        if (i === 1) { x = colStarts[i] + 10; }
                        if (i === 0 || i === 2 || i === 3) { x = colStarts[i] + colWidths[i]/2; align = 'center'; }

                        let displayVal = (i === 0 && isOpening) ? String(v || '') : String(v || (i >= 2 && !isOpening ? '0' : ''));
                        if (!isOpening && (i === 3 || i === 4 || i === 5 || i === 6)) {
                            const num = Number(v);
                            if (!isNaN(num) && v !== '') {
                                displayVal = Math.round(num).toString();
                            }
                        }
                        
                        let textColor = '#000';
                        if (isOpening) {
                            if (i === 1 || i === 4) {
                                textColor = '#78350f';
                            }
                        } else {
                            if (i === 4 && Number(v) > 0) {
                                textColor = '#b91c1c';
                            } else if (i === 5 && Number(v) > 0) {
                                const isVendor = buyer.displayId && String(buyer.displayId).startsWith('V');
                                textColor = isVendor ? '#b91c1c' : '#15803d';
                            } else if (i === 6 && Number(v) > 0) {
                                textColor = '#b91c1c';
                            }
                        }

                        const maxW = colWidths[i] - (i === 1 ? 20 : 15);
                        drawText(displayVal, x, rowY + LINE_H/2, { size: 22, align, weight: '700', maxWidth: maxW, color: textColor });
                        if (i > 0) { ctx.beginPath(); ctx.moveTo(colStarts[i], rowY); ctx.lineTo(colStarts[i], rowY + LINE_H); ctx.stroke(); }
                    });
                    ctx.beginPath(); ctx.moveTo(PAD, rowY + LINE_H); ctx.lineTo(W - PAD, rowY + LINE_H); ctx.stroke();
                };

                let y = 30;
                if (pLayout.isFirst) {
                    // Full Header
                    if (emblemImg) {
                        drawEmblemTopLeft(ctx, emblemImg, PAD + 10, 20, 110);
                    }
                    if (rightEmblemImg) {
                        drawEmblemTopRight(ctx, rightEmblemImg, W - PAD - 10, 20, 100);
                    }
                    const ledgerTextMaxW = W - PAD*2 - ((emblemImg || rightEmblemImg) ? 230 : 0);
                    if (mottoLines.length > 0) {
                        mottoLines.forEach(line => {
                            drawText(line, W/2, y, { size: 20, weight: '700', align: 'center', maxWidth: ledgerTextMaxW });
                            y += 26;
                        });
                        y += 8;
                    }
                    if (name) {
                        drawText(name, W/2, y, { size: 48, weight: '900', align: 'center', maxWidth: ledgerTextMaxW });
                        y += 45;
                    }
                    if (name2) {
                        drawText(name2, W/2, y, { size: 30, weight: '800', align: 'center', maxWidth: ledgerTextMaxW });
                        y += 34;
                    }
                    if (type) {
                        drawText(type, W/2, y, { size: 24, weight: '700', align: 'center', maxWidth: ledgerTextMaxW });
                        y += 28;
                    }
                    if (address) {
                        drawText(address, W/2, y, { size: 20, align: 'center', maxWidth: ledgerTextMaxW });
                        y += 32;
                    }
                    if (emblemImg) y = Math.max(y, 145);

                    // Phones
                    if (phones.length > 0) {
                        ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
                        y += 18;
                        if (phones.length === 1) {
                            drawText(`${cellLbl} : ${phones[0]}`, W/2, y, { size: 20, weight: '700', align: 'center' });
                        } else {
                            drawText(`${cellLbl} : ${phones[0]}`, PAD + 10, y, { size: 20, weight: '700' });
                            drawText(`${cellLbl} : ${phones[1]}`, W - PAD - 10, y, { size: 20, weight: '700', align: 'right' });
                        }
                        y += 22;
                        ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
                        y += 24;
                    } else if (name || name2 || type || address || emblemImg) {
                        ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
                        y += 16;
                    }

                    // Title
                    drawText(statementTitle, W/2, y, { size: 30, weight: '900', align: 'center' });
                    y += 40;

                    // Customer Info
                    drawText(`${customerNoLabel} : ${buyer.displayId || '---'}`, PAD + 10, y, { size: 22, weight: '700' });
                    drawText(`${date} : ${dateLabel}`, W - PAD - 10, y, { size: 22, weight: '700', align: 'right' });
                    y += 28;
                    ctx.font = '700 22px sans-serif';
                    drawText(nameStr, PAD + 10, y, { size: 22, weight: '700', wrapWidth: W - PAD*2 - 20, lineHeight: 28 });
                    y += isNameWrapped ? 58 : 30;

                    // Double Border before table
                    ctx.beginPath(); ctx.lineWidth = 1; ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
                    y += 3;
                    ctx.beginPath(); ctx.lineWidth = 1; ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
                    y += 2;
                } else {
                    // Simplified Header for Continued Pages
                    if (name) {
                        drawText(name, PAD + 10, y + 20, { size: 28, weight: '900' });
                    }
                    drawText(`${lang === 'ta' ? 'அறிக்கை' : 'STATEMENT'} (${lang === 'ta' ? 'தொடர்ச்சி' : 'Continued'})`, W/2, y + 20, { size: 20, weight: '800', align: 'center' });
                    if (phones.length > 0) {
                        drawText(phones.map(p => `${cellLbl} : ${p}`).join(' | '), W - PAD - 10, y + 20, { size: 16, weight: '700', align: 'right' });
                    }
                    y += 45;
                    drawText(`${nameLabel} : ${buyer.name}  |  ${customerNoLabel} : ${buyer.displayId || '---'}`, PAD + 10, y, { size: 18, weight: '700' });
                    drawText(`${date} : ${dateLabel}`, W - PAD - 10, y, { size: 18, weight: '700', align: 'right' });
                    y += 30;
                    ctx.beginPath(); ctx.lineWidth = 1; ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
                    y += 5;
                }

                // Draw Table Header
                const tableStartY = y;
                rect(PAD, y, W - PAD*2, 40);
                colHeaders.forEach((lab, i) => {
                    const hx = colStarts[i] + colWidths[i]/2;
                    const maxW = colWidths[i] - 10;
                    drawText(lab, hx, y + 20, { size: 18, weight: '900', align: 'center', maxWidth: maxW });
                    if (i > 0) { ctx.beginPath(); ctx.moveTo(colStarts[i], y); ctx.lineTo(colStarts[i], y + 40); ctx.stroke(); }
                });
                y += 40;

                const rowsStartY = y;
                // Draw Rows for this page
                for (let idx = pLayout.startIndex; idx < pLayout.endIndex; idx++) {
                    const rowData = allRows[idx];
                    const isOpening = idx === 0;
                    const showDate = isOpening || idx === 1 || rowData.date !== allRows[idx-1].date;
                    
                    let drawRowData = { ...rowData };
                    if (!isOpening) {
                        drawRowData.date = showDate ? rowData.date : '';
                    } else {
                        drawRowData.total = fmtNum(openingBalance);
                    }
                    drawRow(y, drawRowData, isOpening);
                    y += LINE_H;
                }

                // Vertical borders for the table on this page
                rect(PAD, rowsStartY, W - PAD*2, y - rowsStartY);
                ctx.lineWidth = 1.0;
                [colStarts[1], colStarts[2], colStarts[3], colStarts[4], colStarts[5], colStarts[6]].forEach(vx => {
                    ctx.beginPath();
                    ctx.moveTo(vx, tableStartY);
                    ctx.lineTo(vx, y);
                    ctx.stroke();
                });

                // If last page, draw summary box and footer
                if (pLayout.isLast) {
                    y += 30;
                    const sumW = W - PAD*2;
                    rect(PAD, y, sumW, 130);
                    const drawSumRow = (sy, label, val, valueColor = '#000', isTotalSales = false) => {
                        drawText(label, PAD + 15, sy + 22, { size: 22, weight: '800' });
                        const displayVal = isTotalSales 
                            ? fmtNum(openingBalance + val)
                            : fmtNum(val);
                        drawText(displayVal, W - PAD - 15, sy + 22, { size: 22, weight: '900', align: 'right', color: valueColor });
                    };
                    const isVendor = buyer.displayId && String(buyer.displayId).startsWith('V');
                    drawSumRow(y,      totalSalesLabel, summary.sales, '#b91c1c', true);
                    drawSumRow(y + 42, cashRecLabel,    summary.paid, isVendor ? '#b91c1c' : '#15803d');
                    drawSumRow(y + 84, cashLessLabel,   summary.less, '#b91c1c');
                    
                    const finalBal = openingBalance + summary.sales - summary.paid - summary.less;
                    y += 130; // Move below the summary box
                    y += 20;  // Add margin
                    ctx.beginPath(); ctx.moveTo(PAD + 10, y); ctx.lineTo(W - PAD - 10, y); ctx.stroke();
                    drawText(finalBalLabel, PAD + 15, y + 25, { size: 26, weight: '900' });
                    drawText(fmtNum(finalBal), W - PAD - 15, y + 25, { size: 26, weight: '900', align: 'right' });
                    
                    y += 55;
                    drawText(thankYou, W/2, y, { size: 28, align: 'center' });
                }

                // Add Page number at bottom right of each page
                drawText(`${lang === 'ta' ? 'பக்கம்' : 'Page'} ${pageIdx + 1} / ${pagesLayout.length}`, W - PAD - 10, PAGE_H - 30, { size: 16, align: 'right', color: '#64748b', weight: '700' });

                canvas.toBlob((blob) => {
                    resolve({ blob, url: URL.createObjectURL(blob) });
                }, 'image/png');
            });
        });

        return Promise.all(pagePromises);
    }

    const H = headerStartOffset + 60 + 3 + 2 + 40 + ((ledgerRows.length + 1) * LINE_H) + 30 + 130 + 20 + 55 + 55;
    const DPI     = 2;
    const canvas  = document.createElement('canvas');
    canvas.width  = W * DPI;
    canvas.height = H * DPI;
    const ctx     = canvas.getContext('2d');
    ctx.scale(DPI, DPI);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    const drawText = (str, x, y, { size = 20, weight = 'normal', align = 'left', color = '#000', maxWidth, wrapWidth, lineHeight = 28 } = {}) => {
        ctx.font         = `${weight} ${size}px sans-serif`;
        ctx.fillStyle    = color;
        ctx.textAlign    = align;
        ctx.textBaseline = 'middle';
        if (wrapWidth) {
            const words = (str || '').split(' ');
            let line = '';
            let currentY = y;
            for (let i = 0; i < words.length; i++) {
                const testLine = line + words[i] + ' ';
                const testWidth = ctx.measureText(testLine).width;
                if (testWidth > wrapWidth && i > 0) {
                    ctx.fillText(line.trim(), x, currentY, wrapWidth);
                    line = words[i] + ' ';
                    currentY += lineHeight;
                } else {
                    line = testLine;
                }
            }
            ctx.fillText(line.trim(), x, currentY, wrapWidth);
        } else if (maxWidth) {
            ctx.fillText(str || '', x, y, maxWidth);
        } else {
            ctx.fillText(str || '', x, y);
        }
    };

    const rect = (x, y, w, h) => {
        ctx.strokeStyle = '#000';
        ctx.lineWidth   = 1.5;
        ctx.strokeRect(x, y, w, h);
    };

    let y = 30;

    // Header
    if (emblemImg) {
        drawEmblemTopLeft(ctx, emblemImg, PAD + 10, 20, 110);
    }
    if (rightEmblemImg) {
        drawEmblemTopRight(ctx, rightEmblemImg, W - PAD - 10, 20, 100);
    }
    const ledgerTextMaxW = W - PAD*2 - ((emblemImg || rightEmblemImg) ? 230 : 0);
    if (mottoLines.length > 0) {
        mottoLines.forEach(line => {
            drawText(line, W/2, y, { size: 20, weight: '700', align: 'center', maxWidth: ledgerTextMaxW });
            y += 26;
        });
        y += 8;
    }
    if (name) {
        drawText(name, W/2, y, { size: 48, weight: '900', align: 'center', maxWidth: ledgerTextMaxW });
        y += 45;
    }
    if (name2) {
        drawText(name2, W/2, y, { size: 30, weight: '800', align: 'center', maxWidth: ledgerTextMaxW });
        y += 34;
    }
    if (type) {
        drawText(type, W/2, y, { size: 24, weight: '700', align: 'center', maxWidth: ledgerTextMaxW });
        y += 28;
    }
    if (address) {
        drawText(address, W/2, y, { size: 20, align: 'center', maxWidth: ledgerTextMaxW });
        y += 32;
    }
    if (emblemImg) y = Math.max(y, 145);

    // Phones
    if (phones.length > 0) {
        ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
        y += 18;
        if (phones.length === 1) {
            drawText(`${cellLbl} : ${phones[0]}`, W/2, y, { size: 20, weight: '700', align: 'center' });
        } else {
            drawText(`${cellLbl} : ${phones[0]}`, PAD + 10, y, { size: 20, weight: '700' });
            drawText(`${cellLbl} : ${phones[1]}`, W - PAD - 10, y, { size: 20, weight: '700', align: 'right' });
        }
        y += 22;
        ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
        y += 24;
    } else if (name || name2 || type || address || emblemImg) {
        ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
        y += 16;
    }

    // Title
    drawText(statementTitle, W/2, y, { size: 30, weight: '900', align: 'center' });
    y += 40;

    // Customer Info
    drawText(`${customerNoLabel} : ${buyer.displayId || '---'}`, PAD + 10, y, { size: 22, weight: '700' });
    drawText(`${date} : ${dateLabel}`, W - PAD - 10, y, { size: 22, weight: '700', align: 'right' });
    y += 28;
    ctx.font = '700 22px sans-serif';
    const nameStr = `${nameLabel} : ${buyer.name || '---'}`;
    const nameWidth = ctx.measureText(nameStr).width;
    const isNameWrapped = nameWidth > (W - PAD*2 - 20);
    
    drawText(nameStr, PAD + 10, y, { size: 22, weight: '700', wrapWidth: W - PAD*2 - 20, lineHeight: 28 });
    y += isNameWrapped ? 58 : 30;
    
    // Double Border before table
    ctx.beginPath(); ctx.lineWidth = 1; ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
    y += 3;
    ctx.beginPath(); ctx.lineWidth = 1; ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
    y += 2;

    // Header Row
    rect(PAD, y, W - PAD*2, 40);
    colHeaders.forEach((lab, i) => {
        const x = colStarts[i] + colWidths[i]/2;
        const maxW = colWidths[i] - 10;
        drawText(lab, x, y + 20, { size: 18, weight: '900', align: 'center', maxWidth: maxW });
        if (i > 0) { ctx.beginPath(); ctx.moveTo(colStarts[i], y); ctx.lineTo(colStarts[i], y + 40); ctx.stroke(); }
    });
    y += 40;

    const tableStartY = y;

    // Opening Balance Row
    const drawRow = (rowY, data, isOpening = false) => {
        const { date, particulars, weight, rate, total, cashRec, cashLess } = data;
        const formattedDate = (date && date.includes('-') && date.split('-')[0].length === 4)
            ? date.split('-').reverse().join('-')
            : date;
        const vals = [formattedDate, particulars, weight, rate, total, cashRec, cashLess];
        vals.forEach((v, i) => {
            let x = colStarts[i] + 10;
            let align = 'left';
            if (i >= 2) { x = colStarts[i] + colWidths[i] - 10; align = 'right'; }
            if (i === 1) { x = colStarts[i] + 10; }
            if (i === 0 || i === 2 || i === 3) { x = colStarts[i] + colWidths[i]/2; align = 'center'; }

            let displayVal = (i === 0 && isOpening) ? String(v || '') : String(v || (i >= 2 && !isOpening ? '0' : ''));
            if (!isOpening && (i === 3 || i === 4 || i === 5 || i === 6)) {
                const num = Number(v);
                if (!isNaN(num) && v !== '') {
                    displayVal = Math.round(num).toString();
                }
            }
            
            let textColor = '#000';
            if (isOpening) {
                if (i === 1 || i === 4) {
                    textColor = '#78350f';
                }
            } else {
                if (i === 4 && Number(v) > 0) {
                    textColor = '#b91c1c';
                } else if (i === 5 && Number(v) > 0) {
                    const isVendor = buyer.displayId && String(buyer.displayId).startsWith('V');
                    textColor = isVendor ? '#b91c1c' : '#15803d';
                } else if (i === 6 && Number(v) > 0) {
                    textColor = '#b91c1c';
                }
            }

            const maxW = colWidths[i] - (i === 1 ? 20 : 15);
            drawText(displayVal, x, rowY + LINE_H/2, { size: 22, align, weight: '700', maxWidth: maxW, color: textColor });
            if (i > 0) { ctx.beginPath(); ctx.moveTo(colStarts[i], rowY); ctx.lineTo(colStarts[i], rowY + LINE_H); ctx.stroke(); }
        });
        ctx.beginPath(); ctx.moveTo(PAD, rowY + LINE_H); ctx.lineTo(W - PAD, rowY + LINE_H); ctx.stroke();
    };

    const displayStartDate = startDate ? startDate.split('-').reverse().join('/') : '';
    drawRow(y, { date: displayStartDate, particulars: openingBalLabel, weight: '0.00', rate: '0', total: fmtNum(openingBalance), cashRec: '0', cashLess: '0' }, true);
    y += LINE_H;

    // Data Rows
    ledgerRows.forEach((row, idx, arr) => {
        const showDate = idx === 0 || row.date !== arr[idx-1].date;
        drawRow(y, { ...row, date: showDate ? row.date : '' });
        y += LINE_H;
    });

    // Outer Table Borders
    rect(PAD, tableStartY, W - PAD*2, y - tableStartY);

    y += 30;

    // Summary Box
    const sumW = W - PAD*2;
    rect(PAD, y, sumW, 130);
    const drawSumRow = (sy, label, val, valueColor = '#000', isTotalSales = false) => {
        drawText(label, PAD + 15, sy + 22, { size: 22, weight: '800' });
        const displayVal = isTotalSales 
            ? fmtNum(openingBalance + val)
            : fmtNum(val);
        drawText(displayVal, W - PAD - 15, sy + 22, { size: 22, weight: '900', align: 'right', color: valueColor });
    };
    const isVendor = buyer.displayId && String(buyer.displayId).startsWith('V');
    drawSumRow(y,      totalSalesLabel, summary.sales, '#b91c1c', true);
    drawSumRow(y + 42, cashRecLabel,    summary.paid, isVendor ? '#b91c1c' : '#15803d');
    drawSumRow(y + 84, cashLessLabel,   summary.less, '#b91c1c');
    
    // Final Balance Row (with different styling to stand out)
    const finalBal = openingBalance + summary.sales - summary.paid - summary.less;
    y += 130; // Move below the summary box
    y += 20;  // Add margin
    ctx.beginPath(); ctx.moveTo(PAD + 10, y); ctx.lineTo(W - PAD - 10, y); ctx.stroke();
    drawText(finalBalLabel, PAD + 15, y + 25, { size: 26, weight: '900' });
    drawText(fmtNum(finalBal), W - PAD - 15, y + 25, { size: 26, weight: '900', align: 'right' });
    
    y += 55;

    // Footer
    drawText(thankYou, W/2, y, { size: 28, align: 'center' });

    return new Promise((resolve) => {
        canvas.toBlob((blob) => {
            resolve({ blob, url: URL.createObjectURL(blob) });
        }, 'image/png');
    });
}

export async function generatePaymentReceiptCanvas({
    entity,
    payment,
    bizInfo = {},
    labels  = {},
    lang    = 'en'
}) {
    const isTa = lang === 'ta';
    const {
        dateLabel = isTa ? 'தேதி' : 'Date',
        nameLabel = isTa ? 'பெயர்' : 'Name',
        amountLabel = isTa ? 'தொகை' : 'Amount',
        notesLabel = isTa ? 'விபரம்' : 'Notes',
        paymentReceipt = isTa ? 'பணம் பெற்றுக் கொண்டமைக்கான ரசீது' : 'PAYMENT RECEIPT',
        thankYou = isTa ? '🌹 நன்றி 🌹' : '🌹 Thank You 🌹'
    } = labels;

    const motto = String(bizInfo?.motto || '').trim();
    const name = String(bizInfo?.name || '').trim();
    const name2 = String(bizInfo?.name2 || '').trim();
    const type = String(bizInfo?.type || '').trim();
    const address = String(bizInfo?.address || '').trim();
    const phones = getShopPhones(bizInfo);
    const cellLbl = getCellLabel(lang);
    const mottoLines = motto ? parseMottoLines(motto) : [];

    const [emblemImg, rightEmblemImg] = await loadTenantEmblemImages(bizInfo);
    const hasShopBox = Boolean(name || name2 || type || address || phones.length > 0 || emblemImg || rightEmblemImg);
    let boxH = 0;
    if (hasShopBox) {
        boxH = 20;
        if (name) boxH += 62;
        if (name2) boxH += 38;
        if (type) boxH += 34;
        if (address) boxH += 28;
        if (phones.length > 0) boxH += 30;
        boxH = Math.max(emblemImg ? 115 : 60, boxH);
    }

    const mottoH = mottoLines.length > 0 ? (mottoLines.length * 32 + 15) : 0;
    const W = 800;
    const PAD = 50;
    const H = 50 + mottoH + (hasShopBox ? boxH + 25 : 0) + 50 + 210 + 90;

    const DPI = 2;
    const canvas = document.createElement('canvas');
    canvas.width = W * DPI;
    canvas.height = H * DPI;
    const ctx = canvas.getContext('2d');
    ctx.scale(DPI, DPI);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    const drawText = (str, x, y, { size = 22, weight = 'normal', align = 'left', color = '#000', maxWidth } = {}) => {
        ctx.font = `${weight} ${size}px sans-serif`;
        ctx.fillStyle = color;
        ctx.textAlign = align;
        ctx.textBaseline = 'middle';
        if (maxWidth) ctx.fillText(str || '', x, y, maxWidth);
        else ctx.fillText(str || '', x, y);
    };

    let y = 50;
    if (mottoLines.length > 0) {
        mottoLines.forEach(line => {
            drawText(line, W/2, y, { size: 24, weight: '600', align: 'center' });
            y += 32;
        });
        y += 15;
    }

    if (hasShopBox) {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.strokeRect(PAD, y, W - PAD*2, boxH);
        if (emblemImg) {
            drawEmblemTopLeft(ctx, emblemImg, PAD + 12, y + 8, Math.min(boxH - 16, 110));
        }
        if (rightEmblemImg) {
            drawEmblemTopRight(ctx, rightEmblemImg, W - PAD - 12, y + 10, Math.min(boxH - 20, 96));
        }
        const boxTextMaxW = W - PAD*2 - ((emblemImg || rightEmblemImg) ? 220 : 20);
        let curY = y + 12;
        if (name) {
            drawText(name, W/2, curY + 28, { size: 48, weight: '900', align: 'center', maxWidth: boxTextMaxW });
            curY += 62;
        }
        if (name2) {
            drawText(name2, W/2, curY + 16, { size: 28, weight: '800', align: 'center', maxWidth: boxTextMaxW });
            curY += 38;
        }
        if (type) {
            drawText(type, W/2, curY + 14, { size: 22, weight: '700', align: 'center', maxWidth: boxTextMaxW });
            curY += 34;
        }
        if (address) {
            drawText(address, W/2, curY + 12, { size: 18, align: 'center', maxWidth: boxTextMaxW });
            curY += 28;
        }
        if (phones.length === 1) {
            drawText(`${cellLbl} : ${phones[0]}`, W/2, curY + 12, { size: 18, weight: '700', align: 'center' });
        } else if (phones.length === 2) {
            drawText(`${cellLbl} : ${phones[0]}     ${cellLbl} : ${phones[1]}`, W/2, curY + 12, { size: 18, weight: '700', align: 'center' });
        }
        y += boxH + 25;
    }

    drawText(paymentReceipt, W/2, y, { size: 24, weight: '800', align: 'center', color: '#1e293b' });
    y += 50;

    ctx.lineWidth = 1;
    ctx.strokeRect(PAD, y, W - PAD*2, 210);
    
    const drawRow = (ly, label, value, isLast = false, valueColor = '#000') => {
        drawText(label, PAD + 20, ly + 35, { size: 22, weight: '700' });
        drawText(`:  ${value}`, PAD + 250, ly + 35, { size: 22, weight: '800', color: valueColor });
        if (!isLast) {
            ctx.beginPath(); ctx.moveTo(PAD, ly + 70); ctx.lineTo(W - PAD, ly + 70); ctx.stroke();
        }
    };

    const dArr = (payment.date || '').split('-');
    const displayDate = dArr.length === 3 ? `${dArr[2]}-${dArr[1]}-${dArr[0]}` : payment.date;

    const isVendor = payment.type === 'vendor' || (entity.displayId && String(entity.displayId).startsWith('V'));
    const amountColor = isVendor ? '#b91c1c' : '#15803d';

    drawRow(y, dateLabel, displayDate);
    drawRow(y + 70, nameLabel, (entity.nameTa && isTa) ? entity.nameTa : entity.name);
    drawRow(y + 140, amountLabel, `Rs. ${new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2 }).format(payment.amount)}`, true, amountColor);
    
    y += 260;
    drawText(thankYou, W/2, y, { size: 28, align: 'center' });

    return new Promise((resolve) => {
        canvas.toBlob((blob) => {
            resolve({ blob, url: URL.createObjectURL(blob) });
        }, 'image/png');
    });
}

export async function generatePurchaseReceiptCanvas({
    entity, // vendor
    purchase, // { date, grandTotal, items: [...] }
    bizInfo = {},
    labels  = {},
    lang    = 'en'
}) {
    const isTa = lang === 'ta';
    const {
        dateLabel = isTa ? 'தேதி' : 'Date',
        vendorLabel = isTa ? 'விற்பனையாளர்' : 'Vendor',
        totalLabel = isTa ? 'மொத்த தொகை' : 'Total',
        purchaseReceipt = isTa ? 'கொள்முதல் ரசீது' : 'PURCHASE RECEIPT',
        particulars = isTa ? 'விவரம்' : 'Particulars',
        qty = isTa ? 'அளவு' : 'Qty',
        rate = isTa ? 'விலை' : 'Rate',
        amount = isTa ? 'தொகை' : 'Amount',
        thankYou = isTa ? '🌹 நன்றி 🌹' : '🌹 Thank You 🌹'
    } = labels;

    const motto = String(bizInfo?.motto || '').trim();
    const name = String(bizInfo?.name || '').trim();
    const name2 = String(bizInfo?.name2 || '').trim();
    const type = String(bizInfo?.type || '').trim();
    const address = String(bizInfo?.address || '').trim();
    const phones = getShopPhones(bizInfo);
    const cellLbl = getCellLabel(lang);
    const mottoLines = motto ? parseMottoLines(motto) : [];

    const [emblemImg, rightEmblemImg] = await loadTenantEmblemImages(bizInfo);
    const hasShopBox = Boolean(name || name2 || type || address || phones.length > 0 || emblemImg || rightEmblemImg);
    let boxH = 0;
    if (hasShopBox) {
        boxH = 20;
        if (name) boxH += 62;
        if (name2) boxH += 38;
        if (type) boxH += 34;
        if (address) boxH += 28;
        if (phones.length > 0) boxH += 30;
        boxH = Math.max(emblemImg ? 115 : 60, boxH);
    }

    const mottoH = mottoLines.length > 0 ? (mottoLines.length * 32 + 15) : 0;
    const items = purchase.items || [];
    const W = 800;
    const PAD = 50;
    const H = 50 + mottoH + (hasShopBox ? boxH + 40 : 0) + 60 + 40 + 60 + 40 + (items.length * 40) + 20 + 50 + 130;

    const DPI = 2;
    const canvas = document.createElement('canvas');
    canvas.width = W * DPI;
    canvas.height = H * DPI;
    const ctx = canvas.getContext('2d');
    ctx.scale(DPI, DPI);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    const drawText = (str, x, y, { size = 22, weight = 'normal', align = 'left', color = '#000', maxWidth } = {}) => {
        ctx.font = `${weight} ${size}px sans-serif`;
        ctx.fillStyle = color;
        ctx.textAlign = align;
        ctx.textBaseline = 'middle';
        if (maxWidth) ctx.fillText(str || '', x, y, maxWidth);
        else ctx.fillText(str || '', x, y);
    };

    let y = 50;
    if (mottoLines.length > 0) {
        mottoLines.forEach(line => {
            drawText(line, W/2, y, { size: 24, weight: '600', align: 'center' });
            y += 32;
        });
        y += 15;
    }

    if (hasShopBox) {
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.strokeRect(PAD, y, W - PAD*2, boxH);
        if (emblemImg) {
            drawEmblemTopLeft(ctx, emblemImg, PAD + 12, y + 8, Math.min(boxH - 16, 110));
        }
        if (rightEmblemImg) {
            drawEmblemTopRight(ctx, rightEmblemImg, W - PAD - 12, y + 10, Math.min(boxH - 20, 96));
        }
        const boxTextMaxW = W - PAD*2 - ((emblemImg || rightEmblemImg) ? 220 : 20);
        let curY = y + 12;
        if (name) {
            drawText(name, W/2, curY + 28, { size: 48, weight: '900', align: 'center', maxWidth: boxTextMaxW });
            curY += 62;
        }
        if (name2) {
            drawText(name2, W/2, curY + 16, { size: 28, weight: '800', align: 'center', maxWidth: boxTextMaxW });
            curY += 38;
        }
        if (type) {
            drawText(type, W/2, curY + 14, { size: 22, weight: '700', align: 'center', maxWidth: boxTextMaxW });
            curY += 34;
        }
        if (address) {
            drawText(address, W/2, curY + 12, { size: 18, align: 'center', maxWidth: boxTextMaxW });
            curY += 28;
        }
        if (phones.length === 1) {
            drawText(`${cellLbl} : ${phones[0]}`, W/2, curY + 12, { size: 18, weight: '700', align: 'center' });
        } else if (phones.length === 2) {
            drawText(`${cellLbl} : ${phones[0]}     ${cellLbl} : ${phones[1]}`, W/2, curY + 12, { size: 18, weight: '700', align: 'center' });
        }
        y += boxH + 40;
    }

    drawText(purchaseReceipt, W/2, y, { size: 26, weight: '800', align: 'center', color: '#1e293b' });
    y += 60;

    const dArr = (purchase.date || '').split('-');
    const displayDate = dArr.length === 3 ? `${dArr[2]}-${dArr[1]}-${dArr[0]}` : purchase.date;

    drawText(`${dateLabel}: ${displayDate}`, PAD, y, { size: 22, weight: '600' });
    y += 40;
    drawText(`${vendorLabel}: ${ (entity.nameTa && isTa) ? entity.nameTa : entity.name }`, PAD, y, { size: 22, weight: '600' });
    y += 60;

    function fmtNum(n) { return new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2 }).format(n); }

    // Table Header
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(PAD, y, W - PAD*2, 40);
    ctx.strokeRect(PAD, y, W - PAD*2, 40);
    
    drawText(particulars, PAD + 10, y + 20, { size: 18, weight: '700' });
    drawText(qty, PAD + 350, y + 20, { size: 18, weight: '700', align: 'center' });
    drawText(rate, PAD + 480, y + 20, { size: 18, weight: '700', align: 'center' });
    drawText(amount, W - PAD - 10, y + 20, { size: 18, weight: '700', align: 'right' });
    y += 40;

    // Table Rows
    items.forEach((item, idx) => {
        const itemY = y + (idx * 40);
        ctx.strokeRect(PAD, itemY, W - PAD*2, 40);
        
        const flowerName = (item.flowerTypeTa && isTa) ? item.flowerTypeTa : item.flowerType;
        drawText(flowerName, PAD + 10, itemY + 20, { size: 18 });
        drawText(item.quantity?.toString(), PAD + 350, itemY + 20, { size: 18, align: 'center' });
        drawText(item.price?.toString(), PAD + 480, itemY + 20, { size: 18, align: 'center' });
        drawText(fmtNum(item.total), W - PAD - 10, itemY + 20, { size: 18, weight: '700', align: 'right', color: '#b91c1c' });
    });
    
    y += items.length * 40;
    y += 20;

    // Total
    ctx.strokeRect(PAD, y, W - PAD*2, 50);
    drawText(totalLabel, PAD + 10, y + 25, { size: 22, weight: '800' });
    drawText(fmtNum(purchase.grandTotal), W - PAD - 10, y + 25, { size: 22, weight: '900', align: 'right', color: '#b91c1c' });

    y += 100;
    drawText(thankYou, W/2, y, { size: 28, align: 'center' });

    return new Promise((resolve) => {
        canvas.toBlob((blob) => {
            resolve({ blob, url: URL.createObjectURL(blob) });
        }, 'image/png');
    });
}
