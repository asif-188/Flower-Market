import React, { useState, useEffect, useMemo, useContext, useCallback } from 'react';
import { Search, MessageCircle, BarChart2, X, User, ChevronRight, Download, ArrowUpDown, ArrowUp, ArrowDown, RefreshCw } from 'lucide-react';
import * as XLSX from 'xlsx';
import { fetchCollectionOnce, db } from '../utils/storage';
import { doc, getDoc } from 'firebase/firestore';
import { LangContext } from '../components/Layout';
import { generateBuyerReceiptCanvas, generateLedgerCanvas, parseMottoLines, getShopPhones, getCellLabel, formatWhatsAppShopHeader, getTenantEmblems } from '../utils/receiptCanvas';
import WhatsAppIcon from '../components/WhatsAppIcon';
import { useTenant } from '../utils/TenantContext';
import { openWhatsAppDirect, formatDateDDMMYYYY } from '../utils/whatsappHelper';
import { jsPDF } from 'jspdf';
import OpeningBalanceBreakdownModal from '../components/OpeningBalanceBreakdownModal';

const fmt = (n) =>
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(n || 0);

const toDateStr = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${dd}`;
};

const displayDate = (iso) => {
    if (!iso) return '';
    const parts = iso.split('-');
    if (parts.length !== 3) return iso;
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
};

const Reports = () => {
    const { t, lang } = useContext(LangContext);
    const { tenantData } = useTenant();
    const today = toDateStr(new Date());

    const [sales, setSales]       = useState([]);
    const [buyers, setBuyers]     = useState([]);
    const [payments, setPayments] = useState([]);
    const [products, setProducts] = useState([]);
    const [outsidePurchases, setOutsidePurchases] = useState([]);
    const [vendors, setVendors] = useState([]);

    const [fromDate, setFromDate]         = useState(today);
    const [toDate, setToDate]             = useState(today);
    const [appliedFrom, setAppliedFrom]   = useState(today);
    const [appliedTo, setAppliedTo]       = useState(today);
    const [search, setSearch]             = useState('');
    const [sortField, setSortField]       = useState('displayId');
    const [sortOrder, setSortOrder]       = useState('asc');
    const [activePreset, setActivePreset] = useState('today');
    const [detailBuyer, setDetailBuyer]     = useState(null);
    const [breakdownBuyer, setBreakdownBuyer] = useState(null);
    const [showFullLedger, setShowFullLedger] = useState(false);
    const [isDownloading, setIsDownloading]  = useState(false);
    const [sharingRowId, setSharingRowId]    = useState(null);
    const [downloadingRowId, setDownloadingRowId] = useState(null);
    const [mainTableSelectedIndex, setMainTableSelectedIndex] = useState(-1);
    const [isLoadingData, setIsLoadingData] = useState(false);
    const mainTableRowRefs = React.useRef([]);

    const handleSort = (field) => {
        if (sortField === field) {
            setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortField(field);
            setSortOrder(field === 'customerName' || field === 'displayId' ? 'asc' : 'desc');
        }
    };

    const bizInfo = tenantData || {};

    const loadData = useCallback(async () => {
        setIsLoadingData(true);
        try {
            const [sData, bData, pData, prData, opData, vData] = await Promise.all([
                fetchCollectionOnce('sales', true, appliedFrom),
                fetchCollectionOnce('buyers'),
                fetchCollectionOnce('payments', true, appliedFrom),
                fetchCollectionOnce('products'),
                fetchCollectionOnce('outside_purchases', true, appliedFrom),
                fetchCollectionOnce('vendors', true)
            ]);
            setSales(sData);
            setBuyers(bData);
            setPayments(pData);
            setProducts(prData);
            setOutsidePurchases(opData);
            setVendors(vData);
        } catch (err) {
            console.error('Error fetching report data:', err);
        } finally {
            setIsLoadingData(false);
        }
    }, [appliedFrom]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const applyPreset = (preset) => {
        if (preset === 'custom') {
            setActivePreset('custom');
            return;
        }
        const now = new Date();
        let f = toDateStr(now), to = toDateStr(now);
        if (preset === 'month') {
            f  = toDateStr(new Date(now.getFullYear(), now.getMonth(), 1));
            to = toDateStr(new Date(now.getFullYear(), now.getMonth() + 1, 0));
        }
        setFromDate(f); setToDate(to);
        setAppliedFrom(f); setAppliedTo(to);
        setActivePreset(preset);
    };

    const handleApply = () => { setAppliedFrom(fromDate); setAppliedTo(toDate); };

    const report = useMemo(() => {
        // 1. Calculate Opening Balance (Backward from current balance) for each buyer
        const rows = buyers.map(buyer => {
            // Future Transactions (from appliedFrom onwards)
            const futureSales = sales.filter(s => {
                if (s.buyerId !== buyer.id) return false;
                const dt = s.date || (s.timestamp?.toDate ? toDateStr(s.timestamp.toDate()) : null);
                return dt && dt >= appliedFrom;
            });
            const futurePayments = payments.filter(p => {
                if (p.entityId !== buyer.id || p.type !== 'buyer') return false;
                const dt = p.timestamp ? (typeof p.timestamp === 'string' ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : null;
                return dt && dt >= appliedFrom;
            });
            const futureSalesAmt = futureSales.reduce((s, x) => s + (Number(x.grandTotal) || 0), 0);
            const futurePayAmt   = futurePayments.reduce((s, x) => s + (Number(x.amount) || 0) + (Number(x.cashLess) || 0), 0);
            const openingBal     = (buyer.balance || 0) - futureSalesAmt + futurePayAmt;

            // Period Transactions (within [appliedFrom, appliedTo])
            const periodSales = sales.filter(s => {
                if (s.buyerId !== buyer.id) return false;
                const dt = s.date || (s.timestamp?.toDate ? toDateStr(s.timestamp.toDate()) : null);
                return dt && dt >= appliedFrom && dt <= appliedTo;
            });
            const periodPayments = payments.filter(p => {
                if (p.entityId !== buyer.id || p.type !== 'buyer') return false;
                const dt = p.timestamp ? (typeof p.timestamp === 'string' ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : null;
                return dt && dt >= appliedFrom && dt <= appliedTo;
            });

            const salesAmt = periodSales.reduce((s, x) => s + (Number(x.grandTotal) || 0), 0);
            const paidAmt  = periodPayments.reduce((s, x) => s + (Number(x.amount) || 0), 0);
            const lessAmt  = periodPayments.reduce((s, x) => s + (Number(x.cashLess) || 0), 0);

            return {
                id: buyer.id,
                name: buyer.name || 'Unknown',
                taName: buyer.taName || buyer.nameTa || buyer.name || 'Unknown',
                displayId: buyer.displayId || '---',
                opening: openingBal,
                sales: salesAmt,
                paid: paidAmt,
                less: lessAmt,
                balance: openingBal + salesAmt - paidAmt - lessAmt
            };
        });

        // Only show buyers who have activity in the period OR a non-zero opening balance OR non-zero current balance
        return rows.filter(r => r.sales > 0 || r.paid > 0 || r.less > 0 || r.opening !== 0 || r.balance !== 0)
                   .sort((a, b) => b.sales - a.sales);
    }, [sales, payments, buyers, appliedFrom, appliedTo]);
    
    const vendorStats = useMemo(() => {
        const periodPurchases = outsidePurchases.filter(p => {
            const dt = p.date || (p.timestamp?.toDate ? toDateStr(p.timestamp.toDate()) : null);
            return dt && dt >= appliedFrom && dt <= appliedTo;
        });
        const periodPayments = payments.filter(p => {
            if (p.type !== 'vendor') return false;
            const dt = p.timestamp ? (typeof p.timestamp === 'string' ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : null;
            return dt && dt >= appliedFrom && dt <= appliedTo;
        });

        return {
            purchases: periodPurchases.reduce((acc, p) => acc + (p.grandTotal || 0), 0),
            paid: periodPayments.reduce((acc, p) => acc + (p.amount || 0), 0)
        };
    }, [outsidePurchases, payments, appliedFrom, appliedTo]);

    const totalOpening = report.reduce((s, r) => s + r.opening, 0);
    const totalSales   = report.reduce((s, r) => s + r.sales, 0);
    const totalPaid    = report.reduce((s, r) => s + r.paid, 0);
    const totalLess    = report.reduce((s, r) => s + r.less, 0);
    const totalDues    = report.reduce((s, r) => s + Math.max(0, r.balance), 0);

    const filtered = report.filter(r =>
        r.name.toLowerCase().includes(search.toLowerCase()) ||
        r.displayId.toString().includes(search)
    );

    const sortedFiltered = useMemo(() => {
        return [...filtered].sort((a, b) => {
            let valA, valB;
            if (sortField === 'customerName' || sortField === 'displayId') {
                const numA = parseInt(a.displayId, 10);
                const numB = parseInt(b.displayId, 10);
                if (!isNaN(numA) && !isNaN(numB)) {
                    valA = numA;
                    valB = numB;
                } else {
                    valA = (a.name || '').toLowerCase();
                    valB = (b.name || '').toLowerCase();
                }
            } else {
                valA = Number(a[sortField]) || 0;
                valB = Number(b[sortField]) || 0;
            }

            if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
            if (valA > valB) return sortOrder === 'asc' ? 1 : -1;

            const tieA = parseInt(a.displayId, 10) || 0;
            const tieB = parseInt(b.displayId, 10) || 0;
            return tieA - tieB;
        });
    }, [filtered, sortField, sortOrder]);

    const detailTransactionsForList = useMemo(() => {
        if (!detailBuyer) return [];
        const res = [];
        sales.filter(s => s.buyerId === detailBuyer.id).forEach(s => {
            const d = s.date || (s.timestamp?.toDate ? toDateStr(s.timestamp.toDate()) : null);
            if (d && d >= appliedFrom && d <= appliedTo) res.push({ date: d, type: 'SALE', amount: s.grandTotal || 0 });
        });
        payments.filter(p => p.entityId === detailBuyer.id && p.type === 'buyer').forEach(p => {
            const d = p.timestamp ? (typeof p.timestamp === 'string' ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : null;
            if (d && d >= appliedFrom && d <= appliedTo) {
                if (p.amount > 0) res.push({ date: d, type: 'PAID', amount: p.amount || 0 });
                if (p.cashLess > 0) res.push({ date: d, type: 'LESS', amount: p.cashLess || 0 });
            }
        });
        return res.sort((a, b) => b.date.localeCompare(a.date));
    }, [detailBuyer, sales, payments, appliedFrom, appliedTo]);

    // ── Per-row WhatsApp receipt share ──
    // ── Detailed Ledger Print ──
    const handlePrintDetailedReport = () => {
        if (!detailBuyer) return;

        // 1. Calculate Opening Balance (Backward from current balance)
        const futureSales = sales.filter(s => {
            if (s.buyerId !== detailBuyer.id) return false;
            const dt = s.date || (s.timestamp?.toDate ? toDateStr(s.timestamp.toDate()) : null);
            return dt && dt >= appliedFrom;
        });
        const futurePayments = payments.filter(p => {
            if (p.entityId !== detailBuyer.id || p.type !== 'buyer') return false;
            const dt = p.timestamp ? (typeof p.timestamp === 'string' ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : null;
            return dt && dt >= appliedFrom;
        });
        const futureSalesAmt = futureSales.reduce((s, x) => s + (Number(x.grandTotal) || 0), 0);
        const futurePayAmt   = futurePayments.reduce((s, x) => s + (Number(x.amount) || 0) + (Number(x.cashLess) || 0), 0);
        const buyer = buyers.find(b => b.id === detailBuyer.id) || detailBuyer;
        const openingBalance = (buyer.balance || 0) - futureSalesAmt + futurePayAmt;

        // 2. Prepare Detailed Entries for period
        const periodSales = sales.filter(s => {
            if (s.buyerId !== detailBuyer.id) return false;
            const d = s.date || (s.timestamp?.toDate ? toDateStr(s.timestamp.toDate()) : null);
            return d && d >= appliedFrom && d <= appliedTo;
        });
        const periodPayments = payments.filter(p => {
            if (p.entityId !== detailBuyer.id || p.type !== 'buyer') return false;
            const d = p.timestamp ? (typeof p.timestamp === 'string' ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : null;
            return d && d >= appliedFrom && d <= appliedTo;
        });

        const ledgerItems = [];
        periodSales.forEach(s => {
            const date = s.date || (s.timestamp?.toDate ? toDateStr(s.timestamp.toDate()) : '');
            (s.items || []).forEach(item => {
                let descLocalized = item.flowerType;
                if (lang === 'ta') {
                    const foundFlower = products.find(f => f.name?.trim().toLowerCase() === item.flowerType?.trim().toLowerCase());
                    descLocalized = item.flowerTypeTa || foundFlower?.taName || item.flowerType;
                }
                ledgerItems.push({ date, type: 'SALE', desc: descLocalized, qty: item.quantity, price: item.price, total: item.total, credit: 0 });
            });
        });
        periodPayments.forEach(p => {
            const date = p.timestamp ? (typeof p.timestamp === 'string' ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : '';
            if (p.amount > 0) ledgerItems.push({ date, type: 'PAY', desc: t('cashRec'), qty: 0, price: 0, total: 0, credit: p.amount });
            if (p.cashLess > 0) ledgerItems.push({ date, type: 'LESS', desc: t('cashLess'), qty: 0, price: 0, total: 0, credit: p.cashLess });
        });

        ledgerItems.sort((a, b) => a.date.localeCompare(b.date));

        const totalSales    = periodSales.reduce((s, x) => s + (x.grandTotal || 0), 0);
        const totalReceived = periodPayments.reduce((s, x) => s + (x.amount || 0), 0);
        const totalLess     = periodPayments.reduce((s, x) => s + (x.cashLess || 0), 0);
        const closingBalance = openingBalance + totalSales - totalReceived - totalLess;

        // 3. Render and Print (Uses a temporary frame or hidden div)
        const printWindow = window.open('', '_blank');
        const rangeText = appliedFrom === appliedTo ? displayDate(appliedFrom) : `${displayDate(appliedFrom)} - ${displayDate(appliedTo)}`;
        
        const content = `
            <html>
            <head>
                <title>Ledger - ${detailBuyer.name}</title>
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <style>
                    @page { size: A4; margin: 0; }
                    body { font-family: serif; line-height: 1.3; margin: 0; padding: 0; width: 100%; }
                    .print-wrapper { padding: 15mm; box-sizing: border-box; width: 100%; }
                    .header { text-align: center; margin-bottom: 25px; border-bottom: 2px solid #000; padding-bottom: 12px; }
                    .shop-name { font-size: 42px; font-weight: 900; }
                    .report-title { font-size: 26px; font-weight: 900; margin: 12px 0; }
                    table { width: 100%; border-collapse: collapse; margin-top: 15px; }
                    th, td { border: 1.5px solid #000; padding: 10px 12px; font-size: 20px; font-weight: 700; }
                    th { background: #f2f2f2; text-transform: uppercase; font-weight: 900; }
                    .summary { margin-top: 25px; border: 3px solid #000; padding: 15px; break-inside: avoid; }
                    .summary-row { display: flex; justify-content: space-between; padding: 6px 0; font-size: 22px; font-weight: 800; }
                    @media print { .no-print { display: none; } }
                </style>
            </head>
            <body onload="window.print(); window.close();">
                <div class="print-wrapper">
                    <div class="header" style="position: relative; ${getTenantEmblems(bizInfo).hasEmblems ? 'min-height: 110px;' : ''}">
                        ${(() => { const e = getTenantEmblems(bizInfo); return e.hasEmblems ? `<img src="${e.leftUrl}" alt="" style="position: absolute; left: 6px; top: 0; height: 95px; width: auto; object-fit: contain;" /><img src="${e.rightUrl}" alt="" style="position: absolute; right: 6px; top: 4px; height: 85px; width: auto; object-fit: contain;" />` : ''; })()}
                        ${parseMottoLines(bizInfo.motto).map(line => `<div style="font-size: 18px; font-style: italic; margin-bottom: 2px;">${line}</div>`).join('')}
                        ${bizInfo.name ? `<div class="shop-name">${bizInfo.name}</div>` : ''}
                        ${bizInfo.name2 ? `<div style="font-size: 28px; font-weight: 900; margin-bottom: 4px;">${bizInfo.name2}</div>` : ''}
                        ${bizInfo.type ? `<div style="font-size: 22px; font-weight: 800;">${bizInfo.type}</div>` : ''}
                        ${bizInfo.address ? `<div style="font-size: 18px;">${bizInfo.address}</div>` : ''}
                        ${(() => {
                            const phones = getShopPhones(bizInfo);
                            const cellLbl = getCellLabel(lang);
                            if (phones.length === 0) return '';
                            return `<div style="display: flex; justify-content: ${phones.length === 1 ? 'center' : 'space-between'}; border-top: 1px solid #000; padding-top: 6px; margin-top: 6px; font-size: 18px; font-weight: 800;">
                                ${phones.map(p => `<span>${cellLbl} : ${p}</span>`).join('')}
                            </div>`;
                        })()}
                        <div class="report-title">${t('statementTitle')}</div>
                        <div style="text-align: left; font-size: 20px; font-weight: 800; display: flex; justify-content: space-between; line-height: 1.4;">
                            <div>
                                ${t('customerNo')} : ${detailBuyer.displayId}<br/>
                                ${t('name')} : ${lang === 'ta' ? (detailBuyer.nameTa || detailBuyer.name) : detailBuyer.name}
                            </div>
                            <div style="text-align: right;">
                                ${t('date')} : ${rangeText}
                            </div>
                        </div>
                    </div>

                    <table>
                        <thead>
                            <tr>
                                <th style="width: 130px;">${t('date')}</th>
                                <th>${t('particulars')}</th>
                                <th style="text-align: center">${t('weight')}</th>
                                <th style="text-align: center">${t('rate')}</th>
                                <th style="text-align: right">${t('total')}</th>
                                <th style="text-align: right">${t('cashRec')}</th>
                                <th style="text-align: right">${t('cashLess')}</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr>
                                <td align="center"></td>
                                <td style="font-weight: 700; color: #78350f;">${t('openingBalance')}</td>
                                <td align="center">0.00</td>
                                <td align="center">0</td>
                                <td align="right" style="font-weight: 700; color: #78350f;">${openingBalance.toFixed(0)}</td>
                                <td align="right">0</td>
                                <td align="right">0</td>
                            </tr>
                            ${(() => {
                                let rBal = openingBalance;
                                return ledgerItems.map((item, i, arr) => {
                                    rBal = rBal + (item.total || 0) - (item.credit || 0);
                                    const showDate = i === 0 || item.date !== arr[i-1].date;
                                    return `
                                        <tr>
                                            <td align="center" style="font-weight: 700;">${showDate ? displayDate(item.date) : ''}</td>
                                            <td>${item.desc}</td>
                                            <td align="center">${item.type === 'SALE' ? parseFloat(item.qty).toFixed(2) : '0.00'}</td>
                                            <td align="center">${item.type === 'SALE' ? item.price : '0'}</td>
                                            <td align="right" style="font-weight: 700; color: ${item.total > 0 ? '#b91c1c' : '#000'}">${item.total > 0 ? item.total.toFixed(0) : '0'}</td>
                                            <td align="right" style="font-weight: 700; color: #16a34a">${item.type === 'PAY' ? item.credit.toFixed(0) : '0'}</td>
                                            <td align="right" style="font-weight: 700; color: #b91c1c">${item.type === 'LESS' ? item.credit.toFixed(0) : '0'}</td>
                                        </tr>
                                    `;
                                }).join('');
                            })()}
                        </tbody>
                    </table>

                    <div class="summary">
                        <div class="summary-row" style="color: #b91c1c"><span>${t('totalSales')} :</span> <span>${(openingBalance + totalSales).toFixed(2)}</span></div>
                        <div class="summary-row" style="color: #16a34a"><span>${t('cashRec')} :</span> <span>${totalReceived.toFixed(2)}</span></div>
                        <div class="summary-row" style="color: #b91c1c"><span>${t('cashLess')} :</span> <span>${totalLess.toFixed(2)}</span></div>
                        <div class="summary-row" style="border-top: 2px solid #000; margin-top: 5px; padding-top: 6px; font-weight: 900; font-size: 28px;">
                            <span>${t('finalBalance')} :</span> <span>${closingBalance.toFixed(2)}</span>
                        </div>
                    </div>
                    <div style="text-align: center; margin-top: 30px; font-size: 26px; font-weight: 800;">🌹 ${t('thankYou')} 🌹</div>
                </div>
            </body>
            </html>
        `;

        printWindow.document.write(content);
        printWindow.document.close();
    };

    const handleDownloadLedgerPDF = async (buyerRow) => {
        setDownloadingRowId(buyerRow.id);
        const buyer = buyers.find(b => b.id === buyerRow.id) || buyerRow;
        try {
            // 1. Calculate Opening Balance (Backward from current balance)
            const futureSales = sales.filter(s => {
                if (s.buyerId !== buyer.id) return false;
                const dt = s.date || (s.timestamp?.toDate ? toDateStr(s.timestamp.toDate()) : null);
                return dt && dt >= appliedFrom;
            });
            const futurePayments = payments.filter(p => {
                if (p.entityId !== buyer.id || p.type !== 'buyer') return false;
                const dt = p.timestamp ? (typeof p.timestamp === 'string' ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : null;
                return dt && dt >= appliedFrom;
            });
            const futureSalesAmt = futureSales.reduce((s, x) => s + (Number(x.grandTotal) || 0), 0);
            const futurePayAmt   = futurePayments.reduce((s, x) => s + (Number(x.amount) || 0) + (Number(x.cashLess) || 0), 0);
            const openingBalance = (buyer.balance || 0) - futureSalesAmt + futurePayAmt;

            // 2. Period Rows
            const periodSales = sales.filter(s => {
                if (s.buyerId !== buyer.id) return false;
                const d = s.date || (s.timestamp?.toDate ? toDateStr(s.timestamp.toDate()) : null);
                return d && d >= appliedFrom && d <= appliedTo;
            });
            const periodPayments = payments.filter(p => {
                if (p.entityId !== buyer.id || p.type !== 'buyer') return false;
                const d = p.timestamp ? (p.timestamp.substring ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : null;
                return d && d >= appliedFrom && d <= appliedTo;
            });

            const ledgerRows = [];
            const displayDate = d => d ? d.split('-').reverse().join('/') : '';

            // Map and then sort properly by ISO date
            const items = [];
            periodSales.forEach(s => {
                const dateIso = s.date || (s.timestamp?.toDate ? toDateStr(s.timestamp.toDate()) : '');
                (s.items || []).forEach(item => {
                    let descLocalized = item.flowerType;
                    if (lang === 'ta') {
                        const foundFlower = products.find(f => f.name?.trim().toLowerCase() === item.flowerType?.trim().toLowerCase());
                        descLocalized = item.flowerTypeTa || foundFlower?.taName || item.flowerType;
                    }
                    items.push({ dateIso, date: displayDate(dateIso), particulars: descLocalized, weight: parseFloat(item.quantity).toFixed(2), rate: item.price, total: item.total, cashRec: 0, cashLess: 0 });
                });
            });
            periodPayments.forEach(p => {
                const dateIso = p.timestamp ? (typeof p.timestamp === 'string' ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : '';
                if (p.amount > 0) items.push({ dateIso, date: displayDate(dateIso), particulars: t('cashRec'), weight: '0.00', rate: 0, total: 0, cashRec: p.amount, cashLess: 0 });
                if (p.cashLess > 0) items.push({ dateIso, date: displayDate(dateIso), particulars: t('cashLess'), weight: '0.00', rate: 0, total: 0, cashRec: 0, cashLess: p.cashLess });
            });
            items.sort((a, b) => a.dateIso.localeCompare(b.dateIso));
            
            // Clean up rows for canvas
            const finalLedgerRows = items.map(({ dateIso, ...rest }) => rest);

            const summary = {
                sales: periodSales.reduce((s, x) => s + (x.grandTotal || 0), 0),
                paid:  periodPayments.reduce((s, x) => s + (x.amount || 0), 0),
                less:  periodPayments.reduce((s, x) => s + (x.cashLess || 0), 0)
            };

            const pages = await generateLedgerCanvas({
                buyer: { ...buyer, name: lang === 'ta' ? (buyer.nameTa || buyer.name) : buyer.name },
                ledgerRows: finalLedgerRows,
                summary,
                openingBalance,
                bizInfo,
                startDate: appliedFrom,
                labels: {
                    date: t('date'),
                    particulars: t('particulars'),
                    weight: t('weight'),
                    rate: t('rate'),
                    total: t('total'),
                    cashRec: t('cashRec'),
                    cashLess: t('cashLess'),
                    openingBalLabel: t('openingBalance'),
                    statementTitle: t('statementTitle'),
                    customerNoLabel: t('customerNo'),
                    nameLabel: t('name'),
                    totalSalesLabel: t('totalSales') + ' :',
                    cashRecLabel: t('cashRec') + ' :',
                    cashLessLabel: t('cashLess') + ' :',
                    finalBalLabel: t('finalBalance') + ' :',
                    thankYou: '🌹 ' + t('thankYou') + ' 🌹',
                    sNoLabel: t('sNo'),
                    dateLabel: appliedFrom === appliedTo ? displayDate(appliedFrom) : `${displayDate(appliedFrom)} - ${displayDate(appliedTo)}`,
                },
                lang: lang,
                multiPage: true
            });

            const blobToDataURL = (b) => {
                return new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onloadend = () => resolve(reader.result);
                    reader.onerror = reject;
                    reader.readAsDataURL(b);
                });
            };

            const doc = new jsPDF('p', 'mm', 'a4');
            const pageWidth = 210;
            const pageHeight = 297;

            for (let i = 0; i < pages.length; i++) {
                const base64data = await blobToDataURL(pages[i].blob);
                if (i > 0) {
                    doc.addPage();
                }
                doc.addImage(base64data, 'PNG', 0, 0, pageWidth, pageHeight);
            }
            
            const fileName = `statement_${buyer.name.replace(/\s+/g, '_')}_${appliedFrom}_to_${appliedTo}.pdf`;
            doc.save(fileName);
        } catch (err) {
            console.error('Ledger PDF Generation Error:', err);
            alert('❌ Failed to download PDF: ' + err.message);
        } finally {
            setDownloadingRowId(null);
        }
    };

    const handleShareLedger = async (buyerRow) => {
        setSharingRowId(buyerRow.id);
        const buyer = buyers.find(b => b.id === buyerRow.id) || buyerRow;
        try {
            // 1. Calculate Opening Balance (Backward from current balance)
            const futureSales = sales.filter(s => {
                if (s.buyerId !== buyer.id) return false;
                const dt = s.date || (s.timestamp?.toDate ? toDateStr(s.timestamp.toDate()) : null);
                return dt && dt >= appliedFrom;
            });
            const futurePayments = payments.filter(p => {
                if (p.entityId !== buyer.id || p.type !== 'buyer') return false;
                const dt = p.timestamp ? (typeof p.timestamp === 'string' ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : null;
                return dt && dt >= appliedFrom;
            });
            const futureSalesAmt = futureSales.reduce((s, x) => s + (Number(x.grandTotal) || 0), 0);
            const futurePayAmt   = futurePayments.reduce((s, x) => s + (Number(x.amount) || 0) + (Number(x.cashLess) || 0), 0);
            const openingBalance = (buyer.balance || 0) - futureSalesAmt + futurePayAmt;

            // 2. Period Rows
            const periodSales = sales.filter(s => {
                if (s.buyerId !== buyer.id) return false;
                const d = s.date || (s.timestamp?.toDate ? toDateStr(s.timestamp.toDate()) : null);
                return d && d >= appliedFrom && d <= appliedTo;
            });
            const periodPayments = payments.filter(p => {
                if (p.entityId !== buyer.id || p.type !== 'buyer') return false;
                const d = p.timestamp ? (p.timestamp.substring ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : null;
                return d && d >= appliedFrom && d <= appliedTo;
            });

            const ledgerRows = [];
            const displayDate = d => d ? d.split('-').reverse().join('/') : '';

            // Map and then sort properly by ISO date
            const items = [];
            periodSales.forEach(s => {
                const dateIso = s.date || (s.timestamp?.toDate ? toDateStr(s.timestamp.toDate()) : '');
                (s.items || []).forEach(item => {
                    let descLocalized = item.flowerType;
                    if (lang === 'ta') {
                        const foundFlower = products.find(f => f.name?.trim().toLowerCase() === item.flowerType?.trim().toLowerCase());
                        descLocalized = item.flowerTypeTa || foundFlower?.taName || item.flowerType;
                    }
                    items.push({ dateIso, date: displayDate(dateIso), particulars: descLocalized, weight: parseFloat(item.quantity).toFixed(2), rate: item.price, total: item.total, cashRec: 0, cashLess: 0 });
                });
            });
            periodPayments.forEach(p => {
                const dateIso = p.timestamp ? (typeof p.timestamp === 'string' ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : '';
                if (p.amount > 0) items.push({ dateIso, date: displayDate(dateIso), particulars: t('cashRec'), weight: '0.00', rate: 0, total: 0, cashRec: p.amount, cashLess: 0 });
                if (p.cashLess > 0) items.push({ dateIso, date: displayDate(dateIso), particulars: t('cashLess'), weight: '0.00', rate: 0, total: 0, cashRec: 0, cashLess: p.cashLess });
            });
            items.sort((a, b) => a.dateIso.localeCompare(b.dateIso));
            
            // Clean up rows for canvas
            const finalLedgerRows = items.map(({ dateIso, ...rest }) => rest);

            const summary = {
                sales: periodSales.reduce((s, x) => s + (x.grandTotal || 0), 0),
                paid:  periodPayments.reduce((s, x) => s + (x.amount || 0), 0),
                less:  periodPayments.reduce((s, x) => s + (x.cashLess || 0), 0)
            };

            const { blob, url } = await generateLedgerCanvas({
                buyer: { ...buyer, name: lang === 'ta' ? (buyer.nameTa || buyer.name) : buyer.name },
                ledgerRows: finalLedgerRows,
                summary,
                openingBalance,
                bizInfo,
                startDate: appliedFrom,
                labels: {
                    date: t('date'),
                    particulars: t('particulars'),
                    weight: t('weight'),
                    rate: t('rate'),
                    total: t('total'),
                    cashRec: t('cashRec'),
                    cashLess: t('cashLess'),
                    openingBalLabel: t('openingBalance'),
                    statementTitle: t('statementTitle'),
                    customerNoLabel: t('customerNo'),
                    nameLabel: t('name'),
                    totalSalesLabel: t('totalSales') + ' :',
                    cashRecLabel: t('cashRec') + ' :',
                    cashLessLabel: t('cashLess') + ' :',
                    finalBalLabel: t('finalBalance') + ' :',
                    thankYou: '🌹 ' + t('thankYou') + ' 🌹',
                    sNoLabel: t('sNo'),
                    dateLabel: appliedFrom === appliedTo ? displayDate(appliedFrom) : `${displayDate(appliedFrom)} - ${displayDate(appliedTo)}`,
                },
                lang: lang
            });

            const buyerLocName = lang === 'ta' ? (buyer.nameTa || buyer.taName || buyer.name) : buyer.name;
            const summaryText = formatWhatsAppShopHeader(bizInfo, lang) +
                `*${lang === 'ta' ? 'கணக்கு அறிக்கை' : 'Statement For'}:* ${buyerLocName}\n` +
                `*${lang === 'ta' ? 'கால அளவு' : 'Period'}:* ${appliedFrom === appliedTo ? displayDate(appliedFrom) : `${displayDate(appliedFrom)} - ${displayDate(appliedTo)}`}`;

            await openWhatsAppDirect({
                phone: buyer?.contact,
                text: summaryText,
                blob,
                fileName: `statement_${buyer.name.replace(/\s+/g, '_')}.png`
            });
        } catch (err) {
            console.error('Ledger Share Error:', err);
            alert('❌ Failed to share statement: ' + err.message);
        } finally {
            setSharingRowId(null);
        }
    };

    const handleShareRow = async (row) => {
        setSharingRowId(row.id);
        try {
            // Gather flat sales items for this buyer in applied period
            const buyerSales = sales.filter(s => {
                if (s.buyerId !== row.id) return false;
                const d = s.date || (s.timestamp?.toDate ? toDateStr(s.timestamp.toDate()) : null);
                return d && d >= appliedFrom && d <= appliedTo;
            });
            const flatItems = buyerSales.flatMap(s => (s.items || []).map(item => {
                const masterFlower = products.find(f => f.name?.trim().toLowerCase() === item.flowerType?.trim().toLowerCase());
                const localizedName = lang === 'ta'
                    ? (item.flowerTypeTa || masterFlower?.taName || item.flowerType)
                    : (masterFlower?.name || item.flowerType);
                return { ...item, flowerTypeTa: localizedName, flowerType: localizedName };
            }));

            // Payments in period
            const buyerPayments = payments.filter(p => {
                if (p.entityId !== row.id || p.type !== 'buyer') return false;
                const d = p.timestamp
                    ? (typeof p.timestamp === 'string' ? p.timestamp.substring(0, 10)
                        : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp)))
                    : null;
                return d && d >= appliedFrom && d <= appliedTo;
            });
            const paymentsTotal  = buyerPayments.reduce((s, p) => s + (p.amount || 0), 0);
            const cashLessTotal  = buyerPayments.reduce((s, p) => s + (p.cashLess || 0), 0);
            const notesTotal     = buyerPayments.map(p => p.note || p.notes).filter(Boolean).join(', ');

            // prevBalance should be the opening balance at the start of the period
            const prevBalance = row.opening;

            const dateLabel = appliedFrom === appliedTo 
                ? displayDate(appliedFrom)
                : `${displayDate(appliedFrom)} - ${displayDate(appliedTo)}`;

            const { blob, url } = await generateBuyerReceiptCanvas({
                buyer: {
                    ...row,
                    name: lang === 'ta' ? (row.nameTa || row.taName || row.name) : row.name
                },
                salesItems:    flatItems,
                salesTotal:    row.sales,
                paymentsTotal,
                cashLess:      cashLessTotal,
                prevBalance,
                dateLabel,
                notes:         notesTotal,
                bizInfo,
                labels: {
                    date: t('date'),
                    nameLabel: t('name'),
                    oldBalance: t('oldBalance'),
                    cashRec: t('cashRec'),
                    cashLess: t('cashLess'),
                    balance: t('balance'),
                    particulars: t('particulars'),
                    weight: t('weight'),
                    rate: t('rate'),
                    total: t('total'),
                    grandTotalLabel: t('finalBalance'),
                    sNo: t('sNo'),
                    salesLabel: t('sales'),
                    totalSalesLabel: t('totalSales'),
                    thankYou: '🌹 ' + t('thankYou') + ' 🌹',
                },
                lang: lang
            });

            const buyerObj = buyers.find(b => b.id === row.id) || row;
            const rowLocName = lang === 'ta' ? (row.nameTa || row.taName || row.name) : row.name;
            const textMsg = formatWhatsAppShopHeader(bizInfo, lang) +
                `*${t('name')}:* ${rowLocName}\n` +
                `*${t('balance')}:* ₹${row.balance || 0}`;

            await openWhatsAppDirect({
                phone: buyerObj?.contact || row.contact,
                text: textMsg,
                blob,
                fileName: `receipt_${row.name.replace(/\s+/g, '_')}.png`
            });
        } catch (err) {
            console.error('Receipt error:', err);
            alert('❌ Could not generate receipt: ' + err.message);
        } finally {
            setSharingRowId(null);
        }
    };

    const handleWhatsAppShare = async () => {
        if (report.length === 0) return;
        const fromStr = formatDateDDMMYYYY(appliedFrom);
        const toStr = formatDateDDMMYYYY(appliedTo);
        const rangeText = appliedFrom === appliedTo ? fromStr : `${fromStr} ${lang === 'ta' ? 'முதல்' : 'to'} ${toStr}`;
        let msg = formatWhatsAppShopHeader(bizInfo, lang) +
            `*${lang === 'ta' ? 'வாடிக்கையாளர் அறிக்கை' : 'CUSTOMER REPORT'}*\n` +
            `${lang === 'ta' ? 'கால அளவு' : 'Period'}: ${rangeText}\n\n` +
            `${t('openingBalance')}: ${fmt(totalOpening)}\n` +
            `${t('sales')}: ${fmt(totalSales)}\n` +
            `${t('paid')}: ${fmt(totalPaid)}\n` +
            `${t('cashLess')}: ${fmt(totalLess)}\n` +
            `${t('dues')}: ${fmt(totalDues)}`;
        await openWhatsAppDirect({
            phone: detailBuyer?.contact || '',
            text: msg
        });
    };

    const handleDownloadXLSX = async () => {
        if (sortedFiltered.length === 0) return alert('No data to download.');
        setIsDownloading(true);
        try {
            const data = sortedFiltered.map(r => ({ 
                ID: r.displayId, 
                Customer: r.name, 
                'Opening Balance': r.opening,
                Sales: r.sales, 
                Paid: r.paid, 
                'Cash Less': r.less,
                Balance: r.balance 
            }));
            const ws = XLSX.utils.json_to_sheet(data);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'Report');
            const blob = new Blob([XLSX.write(wb, { bookType: 'xlsx', type: 'array' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `Report_${appliedFrom}_to_${appliedTo}.xlsx`;
            a.click();
        } catch (e) { alert('Error: ' + e.message); }
        finally { setIsDownloading(false); }
    };

    const renderSortHeader = (field, label, align = 'left') => {
        const isSorted = sortField === field;
        return (
            <th 
                style={{ 
                    ...S.th, 
                    textAlign: align, 
                    cursor: 'pointer',
                    userSelect: 'none',
                    color: isSorted ? '#16a34a' : '#1e293b',
                    transition: 'color 0.15s'
                }}
                onClick={() => handleSort(field)}
                title={`Sort by ${label}`}
            >
                <div style={{ 
                    display: 'inline-flex', 
                    alignItems: 'center', 
                    gap: '4px',
                    justifyContent: align === 'right' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start'
                }}>
                    <span>{label}</span>
                    {isSorted ? (
                        sortOrder === 'asc' ? <ArrowUp size={13} style={{ color: '#16a34a' }} /> : <ArrowDown size={13} style={{ color: '#16a34a' }} />
                    ) : (
                        <ArrowUpDown size={12} style={{ color: '#9ca3af', opacity: 0.6 }} />
                    )}
                </div>
            </th>
        );
    };

    // Style helpers (matching screenshot)
    const S = {
        page: { background: '#fff', borderRadius: '16px', border: '1px solid #e5e7eb', boxShadow: '0 2px 16px rgba(0,0,0,0.06)', padding: '24px 28px', minHeight: '70vh', fontFamily: 'var(--font-sans)' },
        toolbar: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '18px' },
        th: { padding: '10px 14px', textAlign: 'left', fontSize: '11px', fontWeight: 700, color: '#1e293b', textTransform: 'uppercase', letterSpacing: '0.08em', borderBottom: '1.5px solid #e5e7eb', whiteSpace: 'nowrap', background: '#fff' },
        td: { padding: '12px 14px', fontSize: '14px', color: '#374151', borderBottom: '1px solid #f3f4f6', verticalAlign: 'middle' },
    };

    const STAT_CARDS = [
        { label: t('openingBalance'), value: totalOpening, accent: '#64748b', textColor: '#1e293b', bg: '#f8fafc' },
        { label: t('sales'), value: totalSales, accent: '#ef4444', textColor: '#b91c1c', bg: '#fef2f2' },
        { label: t('paid'), value: totalPaid, accent: '#10b981', textColor: '#15803d', bg: '#f0fdf4' },
        { label: t('cashLess'), value: totalLess, accent: '#ef4444', textColor: '#b91c1c', bg: '#fef2f2' },
        { label: t('purchase'), value: vendorStats.purchases, accent: '#ef4444', textColor: '#b91c1c', bg: '#fef2f2' },
        { label: t('vendorPaid'), value: vendorStats.paid, accent: '#ef4444', textColor: '#b91c1c', bg: '#fef2f2' },
        { label: t('dues'), value: totalDues, accent: '#64748b', textColor: '#1e293b', bg: '#f8fafc' },
    ];

    return (
        <div style={S.page}>

            {/* ── Toolbar ── */}
            <div style={S.toolbar}>
                {/* Title */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginRight: '8px' }}>
                    <span style={{ fontSize: '20px' }}>📊</span>
                    <span style={{ fontSize: '18px', fontWeight: 800, color: '#1e293b', fontFamily: 'var(--font-display)', letterSpacing: '-0.02em' }}>
                        {t('reports')}
                    </span>
                </div>

                {/* Applied range label */}
                <div style={{ padding: '6px 14px', background: '#f8fafc', borderRadius: '100px', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <div style={{ width: '4px', height: '4px', borderRadius: '50%', background: '#16a34a' }} />
                    <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 700, whiteSpace: 'nowrap', fontFamily: 'var(--font-sans)' }}>
                        {appliedFrom === appliedTo ? displayDate(appliedFrom) : `${displayDate(appliedFrom)} — ${displayDate(appliedTo)}`}
                    </span>
                </div>

                {/* Presets Segmented Control */}
                <div style={{ display: 'flex', background: '#f1f5f9', padding: '3px', borderRadius: '10px', gap: '2px', boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.05)', marginLeft: '4px' }}>
                    {['today', 'month', 'custom'].map(p => (
                        <button key={p} onClick={() => applyPreset(p)} style={{
                            padding: '6px 15px', borderRadius: '7px', border: 'none',
                            background: activePreset === p ? '#fff' : 'transparent',
                            color: activePreset === p ? '#16a34a' : '#64748b',
                            boxShadow: activePreset === p ? '0 2px 6px rgba(0,0,0,0.08)' : 'none',
                            fontSize: '11px', fontWeight: 800, cursor: 'pointer',
                            textTransform: 'uppercase', letterSpacing: '0.05em',
                            fontFamily: 'var(--font-sans)', transition: 'all 0.2s',
                        }}>
                            {p === 'today' ? t('today') : p === 'month' ? t('month') : t('custom') || 'Custom'}
                        </button>
                    ))}
                </div>

                {/* Custom range inputs (hidden by default) */}
                {activePreset === 'custom' && (
                    <div className="animate-in slide-in-from-left-2 fade-in" style={{ display: 'flex', alignItems: 'center', gap: '8px', paddingLeft: '12px', borderLeft: '1.5px solid #e2e8f0', marginLeft: '6px' }}>
                        <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)}
                            style={{ padding: '5px 8px', borderRadius: '8px', border: '1.5px solid #e2e8f0', fontSize: '12px', fontWeight: 600, color: '#374151', outline: 'none', fontFamily: 'var(--font-sans)', cursor: 'pointer' }}
                            onFocus={e => e.target.style.borderColor = '#16a34a'}
                            onBlur={e => e.target.style.borderColor = '#e2e8f0'}
                        />
                        <span style={{ fontSize: '11px', color: '#9ca3af', fontWeight: 700, textTransform: 'uppercase' }}>To</span>
                        <input type="date" value={toDate} onChange={e => setToDate(e.target.value)}
                            style={{ padding: '5px 8px', borderRadius: '8px', border: '1.5px solid #e2e8f0', fontSize: '12px', fontWeight: 600, color: '#374151', outline: 'none', fontFamily: 'var(--font-sans)', cursor: 'pointer' }}
                            onFocus={e => e.target.style.borderColor = '#16a34a'}
                            onBlur={e => e.target.style.borderColor = '#e2e8f0'}
                        />
                        <button onClick={handleApply} style={{
                            padding: '6px 18px', borderRadius: '8px', background: '#16a34a', border: 'none',
                            color: '#fff', fontSize: '11px', fontWeight: 800, cursor: 'pointer',
                            textTransform: 'uppercase', letterSpacing: '0.05em',
                            fontFamily: 'var(--font-sans)',
                        }}>
                            {t('apply')}
                        </button>
                    </div>
                )}

                <div style={{ flex: 1 }} />

                {/* Refresh Data Button */}
                <button 
                    onClick={loadData} 
                    disabled={isLoadingData} 
                    title="Refresh Data"
                    style={{ width: '34px', height: '34px', borderRadius: '8px', border: '1.5px solid #e2e8f0', background: '#fff', color: '#16a34a', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                    onMouseEnter={e => { e.currentTarget.style.background = '#f0fdf4'; }}
                    onMouseLeave={e => { e.currentTarget.style.background = '#fff'; }}
                >
                    <RefreshCw size={15} className={isLoadingData ? 'animate-spin' : ''} />
                </button>

                {/* WhatsApp */}
                <button onClick={handleWhatsAppShare} title="Share on WhatsApp"
                    style={{ width: '34px', height: '34px', borderRadius: '8px', border: '1.5px solid #22c55e', background: '#fff', color: '#22c55e', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                    onMouseEnter={e => { e.currentTarget.style.background = '#22c55e'; e.currentTarget.style.color = '#fff'; }}
                    onMouseLeave={e => { e.currentTarget.style.background = '#fff'; e.currentTarget.style.color = '#22c55e'; }}
                >
                    <WhatsAppIcon size={16} />
                </button>

                {/* Excel / Bar chart */}
                <button onClick={handleDownloadXLSX} disabled={isDownloading} title="Download Excel"
                    style={{ width: '34px', height: '34px', borderRadius: '8px', border: '1.5px solid #e2e8f0', background: '#fff', color: '#64748b', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                    onMouseEnter={e => { e.currentTarget.style.background = '#f1f5f9'; }}
                    onMouseLeave={e => { e.currentTarget.style.background = '#fff'; }}
                >
                    {isDownloading
                        ? <div style={{ width: '14px', height: '14px', border: '2px solid #e2e8f0', borderTopColor: '#16a34a', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
                        : <BarChart2 size={16} />
                    }
                </button>
            </div>

            {/* ── Stat Cards + Search Row ── */}
            <div style={{ display: 'flex', gap: '10px', marginBottom: '18px', flexWrap: 'wrap', alignItems: 'stretch' }}>
                {STAT_CARDS.map(card => (
                    <div key={card.label} style={{ flex: '1 1 auto', minWidth: '130px', borderRadius: '10px', border: `1.5px solid ${card.accent}22`, background: card.bg, padding: '12px 16px' }}>
                        <div style={{ fontSize: '10px', fontWeight: 700, color: card.accent, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '4px' }}>{card.label}</div>
                        <div style={{ fontSize: '15px', fontWeight: 800, color: card.textColor, wordBreak: 'break-word' }}>{fmt(card.value)}</div>
                    </div>
                ))}

                {/* Search */}
                <div style={{ flex: '1 1 200px', minWidth: '180px', position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <Search size={14} style={{ position: 'absolute', left: '12px', color: '#9ca3af', pointerEvents: 'none' }} />
                    <input type="text" placeholder="Search by name or ID..."
                        value={search} onChange={e => setSearch(e.target.value)}
                        style={{ width: '100%', padding: '10px 12px 10px 34px', borderRadius: '10px', border: '1.5px solid #e2e8f0', fontSize: '13px', color: '#374151', background: '#fff', outline: 'none', fontFamily: 'var(--font-sans)' }}
                        onFocus={e => e.target.style.borderColor = '#16a34a'}
                        onBlur={e => e.target.style.borderColor = '#e2e8f0'}
                    />
                </div>

                {/* Sort Selector Dropdown */}
                <div style={{ flex: '0 0 auto', minWidth: '170px', display: 'flex', alignItems: 'center' }}>
                    <select
                        value={`${sortField}-${sortOrder}`}
                        onChange={(e) => {
                            const parts = e.target.value.split('-');
                            const o = parts.pop();
                            const f = parts.join('-');
                            setSortField(f);
                            setSortOrder(o);
                        }}
                        style={{
                            width: '100%',
                            padding: '10px 12px',
                            borderRadius: '10px',
                            border: '1.5px solid #e2e8f0',
                            fontSize: '13px',
                            fontWeight: 600,
                            color: '#374151',
                            background: '#fff',
                            outline: 'none',
                            fontFamily: 'var(--font-sans)',
                            cursor: 'pointer'
                        }}
                        onFocus={e => e.target.style.borderColor = '#16a34a'}
                        onBlur={e => e.target.style.borderColor = '#e2e8f0'}
                    >
                        <option value="displayId-asc">Sort: Customer ID (#1 → #999)</option>
                        <option value="displayId-desc">Sort: Customer ID (#999 → #1)</option>
                        <option value="customerName-asc">Sort: Customer Name (A → Z)</option>
                        <option value="customerName-desc">Sort: Customer Name (Z → A)</option>
                        <option value="opening-desc">Sort: Opening Balance (High → Low)</option>
                        <option value="opening-asc">Sort: Opening Balance (Low → High)</option>
                        <option value="sales-desc">Sort: Sales (High → Low)</option>
                        <option value="sales-asc">Sort: Sales (Low → High)</option>
                        <option value="paid-desc">Sort: Paid (High → Low)</option>
                        <option value="paid-asc">Sort: Paid (Low → High)</option>
                        <option value="less-desc">Sort: Cash Less (High → Low)</option>
                        <option value="less-asc">Sort: Cash Less (Low → High)</option>
                        <option value="balance-desc">Sort: Balance (High → Low)</option>
                        <option value="balance-asc">Sort: Balance (Low → High)</option>
                    </select>
                </div>
            </div>

            {/* ── Table ── */}
            <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                        <tr>
                            {renderSortHeader('displayId', t('customerName'))}
                            {renderSortHeader('opening', t('openingBalance'), 'right')}
                            {renderSortHeader('sales', t('sales'), 'right')}
                            {renderSortHeader('paid', t('paid'), 'right')}
                            {renderSortHeader('less', t('cashLess'), 'right')}
                            {renderSortHeader('balance', t('balance'), 'right')}
                            <th style={{ ...S.th, textAlign: 'center' }}>{t('action')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {sortedFiltered.length === 0 ? (
                            <tr>
                                <td colSpan={7} style={{ padding: '60px 16px', textAlign: 'center', color: '#9ca3af', fontStyle: 'italic', fontSize: '14px' }}>
                                    {t('noRecords')}
                                </td>
                            </tr>
                        ) : (
                            sortedFiltered.map((row, idx) => {
                                const isHighlighted = mainTableSelectedIndex === idx;
                                return (
                                    <tr key={row.id}
                                        ref={el => mainTableRowRefs.current[idx] = el}
                                        tabIndex={0}
                                        onClick={() => setMainTableSelectedIndex(idx)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'ArrowDown') {
                                                e.preventDefault();
                                                const nextIdx = Math.min(idx + 1, sortedFiltered.length - 1);
                                                setMainTableSelectedIndex(nextIdx);
                                                mainTableRowRefs.current[nextIdx]?.focus();
                                            } else if (e.key === 'ArrowUp') {
                                                e.preventDefault();
                                                const prevIdx = Math.max(idx - 1, 0);
                                                setMainTableSelectedIndex(prevIdx);
                                                mainTableRowRefs.current[prevIdx]?.focus();
                                            } else if (e.key === 'Enter') {
                                                setDetailBuyer(row);
                                                setShowFullLedger(false);
                                            }
                                        }}
                                        style={{ 
                                            background: isHighlighted ? '#16a34a' : (idx % 2 === 0 ? '#fff' : '#fafafa'),
                                            color: isHighlighted ? '#fff' : '#374151',
                                            cursor: 'pointer',
                                            outline: 'none'
                                        }}
                                        onMouseEnter={e => !isHighlighted && (e.currentTarget.style.background = '#f0fdf4')}
                                        onMouseLeave={e => !isHighlighted && (e.currentTarget.style.background = idx % 2 === 0 ? '#fff' : '#fafafa')}
                                    >
                                        <td style={S.td}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <span style={{ 
                                                    background: isHighlighted ? 'rgba(255,255,255,0.2)' : '#f0fdf4', 
                                                    border: '1px solid ' + (isHighlighted ? 'rgba(255,255,255,0.4)' : '#bbf7d0'), 
                                                    color: isHighlighted ? '#fff' : '#15803d', 
                                                    fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '5px' 
                                                }}>
                                                    #{row.displayId}
                                                </span>
                                                <span style={{ fontWeight: 600, color: isHighlighted ? '#fff' : '#1e293b' }}>
                                                    {lang === 'ta' ? (row.taName || row.name) : row.name}
                                                </span>
                                            </div>
                                        </td>
                                        <td 
                                            onClick={(e) => { e.stopPropagation(); setBreakdownBuyer(buyers.find(b => b.id === row.id) || row); }}
                                            title="Click to view Opening Balance breakdown"
                                            style={{ ...S.td, textAlign: 'right', fontWeight: 700, color: isHighlighted ? '#fff' : '#1e293b', cursor: 'pointer' }}
                                        >
                                            <span style={{ borderBottom: isHighlighted ? '1px dotted #fff' : '1px dotted #64748b' }}>
                                                {fmt(row.opening)}
                                            </span>
                                        </td>
                                        <td style={{ ...S.td, textAlign: 'right', fontWeight: 700, color: isHighlighted ? '#fff' : '#dc2626' }}>{fmt(row.sales)}</td>
                                        <td style={{ ...S.td, textAlign: 'right', fontWeight: 700, color: isHighlighted ? '#fff' : '#15803d' }}>{fmt(row.paid)}</td>
                                        <td style={{ ...S.td, textAlign: 'right', fontWeight: 700, color: isHighlighted ? '#fff' : '#dc2626' }}>{fmt(row.less)}</td>
                                        <td style={{ ...S.td, textAlign: 'right', fontWeight: 700, color: isHighlighted ? '#fff' : '#1e293b' }}>{fmt(row.balance)}</td>
                                        <td style={{ ...S.td, textAlign: 'center' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                                                <button onClick={() => { setDetailBuyer(row); setShowFullLedger(false); }}
                                                    style={{ 
                                                        background: isHighlighted ? 'rgba(255,255,255,0.1)' : '#f0fdf4', 
                                                        border: '1px solid ' + (isHighlighted ? 'rgba(255,255,255,0.5)' : '#bbf7d0'), 
                                                        color: isHighlighted ? '#fff' : '#16a34a', 
                                                        fontSize: '12px', fontWeight: 700, padding: '5px 12px', borderRadius: '8px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px', fontFamily: 'var(--font-sans)' 
                                                    }}
                                                    onMouseEnter={e => { if(!isHighlighted) { e.currentTarget.style.background = '#16a34a'; e.currentTarget.style.color = '#fff'; }}}
                                                    onMouseLeave={e => { if(!isHighlighted) { e.currentTarget.style.background = '#f0fdf4'; e.currentTarget.style.color = '#16a34a'; }}}
                                                >
                                                    {t('view')} <ChevronRight size={13} />
                                                </button>

                                                <button
                                                    onClick={() => handleShareRow(row)}
                                                    disabled={sharingRowId === row.id}
                                                    title="Share receipt on WhatsApp"
                                                    style={{
                                                        width: '32px', height: '32px', borderRadius: '8px',
                                                        border: '1.5px solid ' + (isHighlighted ? 'rgba(255,255,255,0.5)' : '#22c55e'), 
                                                        background: isHighlighted ? 'rgba(255,255,255,0.1)' : '#fff',
                                                        color: isHighlighted ? '#fff' : '#22c55e', display: 'inline-flex',
                                                        alignItems: 'center', justifyContent: 'center',
                                                        cursor: sharingRowId === row.id ? 'not-allowed' : 'pointer',
                                                        opacity: sharingRowId === row.id ? 0.5 : 1,
                                                        flexShrink: 0,
                                                    }}
                                                    onMouseEnter={e => { if (!isHighlighted && sharingRowId !== row.id) { e.currentTarget.style.background='#22c55e'; e.currentTarget.style.color='#fff'; }}}
                                                    onMouseLeave={e => { if (!isHighlighted) { e.currentTarget.style.background='#fff'; e.currentTarget.style.color='#22c55e'; }}}
                                                >
                                                    {sharingRowId === row.id
                                                        ? <div style={{ width:'14px', height:'14px', border:'2px solid ' + (isHighlighted ? '#fff' : '#22c55e33'), borderTopColor: isHighlighted ? '#fff' : '#22c55e', borderRadius:'50%', animation:'spin 0.7s linear infinite' }} />
                                                        : <WhatsAppIcon size={14} />
                                                    }
                                                </button>

                                                <button
                                                    onClick={() => handleDownloadLedgerPDF(row)}
                                                    disabled={downloadingRowId === row.id}
                                                    title="Download PDF Ledger"
                                                    style={{
                                                        width: '32px', height: '32px', borderRadius: '8px',
                                                        border: '1.5px solid ' + (isHighlighted ? 'rgba(255,255,255,0.5)' : '#3b82f6'), 
                                                        background: isHighlighted ? 'rgba(255,255,255,0.1)' : '#fff',
                                                        color: isHighlighted ? '#fff' : '#3b82f6', display: 'inline-flex',
                                                        alignItems: 'center', justifyContent: 'center',
                                                        cursor: downloadingRowId === row.id ? 'not-allowed' : 'pointer',
                                                        opacity: downloadingRowId === row.id ? 0.5 : 1,
                                                        flexShrink: 0,
                                                    }}
                                                    onMouseEnter={e => { if (!isHighlighted && downloadingRowId !== row.id) { e.currentTarget.style.background='#3b82f6'; e.currentTarget.style.color='#fff'; }}}
                                                    onMouseLeave={e => { if (!isHighlighted) { e.currentTarget.style.background='#fff'; e.currentTarget.style.color='#3b82f6'; }}}
                                                >
                                                    {downloadingRowId === row.id
                                                        ? <div style={{ width:'14px', height:'14px', border:'2px solid ' + (isHighlighted ? '#fff' : '#3b82f633'), borderTopColor: isHighlighted ? '#fff' : '#3b82f6', borderRadius:'50%', animation:'spin 0.7s linear infinite' }} />
                                                        : <Download size={14} />
                                                    }
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

            {/* ── Detail Modal ── */}
            {detailBuyer && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: '16px' }}>
                    <div style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: showFullLedger ? '1200px' : '560px', transition: 'all 0.3s ease', boxShadow: '0 20px 60px rgba(0,0,0,0.15)', overflow: 'hidden', fontFamily: 'var(--font-sans)' }}>
                        <div style={{ padding: '20px 24px 16px', borderBottom: '1px solid #f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <div>
                                <div style={{ fontSize: '16px', fontWeight: 800, color: '#1e293b', fontFamily: 'var(--font-display)' }}>{detailBuyer.name}</div>
                                <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Customer Ledger • #{detailBuyer.displayId}</div>
                            </div>
                            <button onClick={() => setDetailBuyer(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9ca3af', display: 'flex' }}><X size={20} /></button>
                        </div>

                        {/* Mini summary */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', gap: '8px', padding: '16px 24px 0' }}>
                            {[
                                { l: t('openingBalance'), v: detailBuyer.opening, c: '#64748b', bg: '#f8fafc', isOpening: true },
                                { l: t('sales'), v: detailBuyer.sales, c: '#dc2626', bg: '#fef2f2' },
                                { l: t('paid'), v: detailBuyer.paid, c: '#15803d', bg: '#f0fdf4' },
                                { l: t('cashLess'), v: detailBuyer.less, c: '#dc2626', bg: '#fef2f2' },
                                { l: t('balance'), v: detailBuyer.balance, c: '#64748b', bg: '#f8fafc' }
                            ].map(x => (
                                <div key={x.l}
                                    onClick={() => x.isOpening && setBreakdownBuyer(buyers.find(b => b.id === detailBuyer.id) || detailBuyer)}
                                    title={x.isOpening ? "Click to view Opening Balance breakdown" : undefined}
                                    style={{ 
                                        background: x.bg, 
                                        borderRadius: '10px', 
                                        padding: '10px 12px', 
                                        border: `1px solid ${x.c}22`,
                                        cursor: x.isOpening ? 'pointer' : 'default'
                                    }}
                                >
                                    <div style={{ fontSize: '9px', fontWeight: 700, color: x.c, textTransform: 'uppercase', marginBottom: '3px', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                        {x.l} {x.isOpening && <span style={{ fontSize: '8px', color: '#2563eb' }}>ℹ️</span>}
                                    </div>
                                    <div style={{ fontSize: '13px', fontWeight: 800, color: '#1e293b' }}>{fmt(x.v)}</div>
                                </div>
                            ))}
                        </div>

                        <div style={{ padding: '16px 24px', maxHeight: '50vh', overflowY: 'auto' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                                <div style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.1em' }}>{t('transactionHistory')}</div>
                                <div style={{ display: 'flex', gap: '8px' }}>
                                    <button onClick={() => setShowFullLedger(!showFullLedger)}
                                        style={{ padding: '5px 12px', borderRadius: '7px', background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', fontSize: '11px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                        {showFullLedger ? `✖️ ${t('closeView')}` : `👁️ ${t('viewLedger')}`}
                                    </button>
                                    <button onClick={() => handleShareLedger(detailBuyer)}
                                        disabled={sharingRowId === detailBuyer.id}
                                        style={{ padding: '5px 12px', borderRadius: '7px', background: '#22c55e', border: 'none', color: '#fff', fontSize: '11px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                        {sharingRowId === detailBuyer.id
                                            ? <div style={{ width: '14px', height: '14px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
                                            : <><MessageCircle size={14} /> WhatsApp</>
                                        }
                                    </button>
                                    <button onClick={() => handleDownloadLedgerPDF(detailBuyer)}
                                        disabled={downloadingRowId === detailBuyer.id}
                                        style={{ padding: '5px 12px', borderRadius: '7px', background: '#3b82f6', border: 'none', color: '#fff', fontSize: '11px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                        {downloadingRowId === detailBuyer.id
                                            ? <div style={{ width: '14px', height: '14px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
                                            : <><Download size={14} /> PDF</>
                                        }
                                    </button>
                                    <button onClick={handlePrintDetailedReport}
                                        style={{ padding: '5px 12px', borderRadius: '7px', background: '#1e293b', border: 'none', color: '#fff', fontSize: '11px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                        🖨️ {t('printLedger')}
                                    </button>
                                </div>
                            </div>
                            {showFullLedger ? (
                                <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                                        <thead>
                                            <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0' }}>
                                                <th style={{ padding: '10px', textAlign: 'left' }}>{t('date')}</th>
                                                <th style={{ padding: '10px', textAlign: 'left' }}>{t('particulars')}</th>
                                                <th style={{ padding: '10px', textAlign: 'right' }}>{t('weight')}</th>
                                                <th style={{ padding: '10px', textAlign: 'right' }}>{t('rate')}</th>
                                                <th style={{ padding: '10px', textAlign: 'right' }}>{t('total')}</th>
                                                <th style={{ padding: '10px', textAlign: 'right' }}>{t('cashRec')}</th>
                                                <th style={{ padding: '10px', textAlign: 'right' }}>{t('cashLess')}</th>
                                                <th style={{ padding: '10px', textAlign: 'right', background: '#fffbeb' }}>{t('balance')}</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {(() => {
                                                // Pre-calculate ledger logic for system view
                                                const d = detailBuyer;
                                                const buyerObj = buyers.find(b => b.id === d.id) || d;
                                                const futureSales = sales.filter(s => {
                                                    if (s.buyerId !== d.id) return false;
                                                    const dt = s.date || (s.timestamp?.toDate ? toDateStr(s.timestamp.toDate()) : null);
                                                    return dt && dt >= appliedFrom;
                                                });
                                                const futurePayments = payments.filter(p => {
                                                    if (p.entityId !== d.id || p.type !== 'buyer') return false;
                                                    const dt = p.timestamp ? (typeof p.timestamp === 'string' ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : null;
                                                    return dt && dt >= appliedFrom;
                                                });
                                                const futureSalesAmt = futureSales.reduce((s, x) => s + (Number(x.grandTotal) || 0), 0);
                                                const futurePayAmt   = futurePayments.reduce((s, x) => s + (Number(x.amount) || 0) + (Number(x.cashLess) || 0), 0);
                                                let runningBal = (buyerObj.balance || 0) - futureSalesAmt + futurePayAmt;

                                                // Interleave sales items and payments
                                                const periodSales = sales.filter(s => s.buyerId === d.id && (s.date || toDateStr(s.timestamp?.toDate ? s.timestamp.toDate() : new Date())) >= appliedFrom && (s.date || toDateStr(s.timestamp?.toDate ? s.timestamp.toDate() : new Date())) <= appliedTo);
                                                const periodPayments = payments.filter(p => p.entityId === d.id && p.type === 'buyer' && (p.timestamp ? (typeof p.timestamp === 'string' ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : '') >= appliedFrom && (p.timestamp ? (typeof p.timestamp === 'string' ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : '') <= appliedTo);

                                                const sysItems = [];
                                                periodSales.forEach(s => {
                                                    const date = s.date || (s.timestamp?.toDate ? toDateStr(s.timestamp.toDate()) : '');
                                                    (s.items || []).forEach(item => {
                                                        let descLocalized = item.flowerType;
                                                        if (lang === 'ta') {
                                                            const foundFlower = products.find(f => f.name?.trim().toLowerCase() === item.flowerType?.trim().toLowerCase());
                                                            descLocalized = item.flowerTypeTa || foundFlower?.taName || item.flowerType;
                                                        }
                                                        sysItems.push({ date, desc: descLocalized, qty: item.quantity, price: item.price, total: item.total, credit: 0, less: 0 });
                                                    });
                                                });
                                                periodPayments.forEach(p => {
                                                    const date = p.timestamp ? (typeof p.timestamp === 'string' ? p.timestamp.substring(0, 10) : toDateStr(p.timestamp.toDate ? p.timestamp.toDate() : new Date(p.timestamp))) : '';
                                                    if (p.amount > 0) sysItems.push({ date, desc: t('cashRec'), qty: 0, price: 0, total: 0, credit: p.amount, less: 0 });
                                                    if (p.cashLess > 0) sysItems.push({ date, desc: t('cashLess'), qty: 0, price: 0, total: 0, credit: 0, less: p.cashLess });
                                                });
                                                sysItems.sort((a,b) => a.date.localeCompare(b.date));

                                                return (
                                                    <>
                                                        <tr style={{ background: '#fef3c7', fontWeight: 700 }}>
                                                            <td style={{ padding: '8px' }}>{displayDate(appliedFrom)}</td>
                                                            <td 
                                                                onClick={() => setBreakdownBuyer(buyers.find(b => b.id === detailBuyer.id) || detailBuyer)}
                                                                style={{ padding: '8px', cursor: 'pointer', color: '#92400e' }}
                                                                title="Click to view Opening Balance breakdown"
                                                            >
                                                                {t('openingBalance')} <span style={{ fontSize: '10px' }}>ℹ️</span>
                                                            </td>
                                                            <td colSpan={5}></td>
                                                            <td 
                                                                onClick={() => setBreakdownBuyer(buyers.find(b => b.id === detailBuyer.id) || detailBuyer)}
                                                                style={{ padding: '8px', textAlign: 'right', cursor: 'pointer', color: '#92400e' }}
                                                                title="Click to view Opening Balance breakdown"
                                                            >
                                                                <span style={{ borderBottom: '1px dotted #92400e' }}>{fmt(runningBal)}</span>
                                                            </td>
                                                        </tr>
                                                        {sysItems.map((it, idx) => {
                                                            runningBal = runningBal + it.total - it.credit - it.less;
                                                            return (
                                                                <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                                                    <td style={{ padding: '8px' }}>{displayDate(it.date)}</td>
                                                                    <td style={{ padding: '8px', fontWeight: 600 }}>{it.desc}</td>
                                                                    <td style={{ padding: '8px', textAlign: 'right' }}>{it.qty > 0 ? parseFloat(it.qty).toFixed(2) : '—'}</td>
                                                                    <td style={{ padding: '8px', textAlign: 'right' }}>{it.price > 0 ? it.price : '—'}</td>
                                                                    <td style={{ padding: '8px', textAlign: 'right', fontWeight: 700, color: it.total > 0 ? '#dc2626' : 'inherit' }}>{it.total > 0 ? fmt(it.total) : '—'}</td>
                                                                    <td style={{ padding: '8px', textAlign: 'right', color: '#16a34a', fontWeight: 700 }}>{it.credit > 0 ? fmt(it.credit) : '—'}</td>
                                                                    <td style={{ padding: '8px', textAlign: 'right', color: '#dc2626', fontWeight: 700 }}>{it.less > 0 ? fmt(it.less) : '—'}</td>
                                                                    <td style={{ padding: '8px', textAlign: 'right', fontWeight: 800, background: '#fffbeb' }}>{fmt(runningBal)}</td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </>
                                                );
                                            })()}
                                        </tbody>
                                    </table>
                                </div>
                            ) : detailTransactionsForList.length === 0 ? (
                                <div style={{ padding: '36px 16px', textAlign: 'center', color: '#9ca3af', fontStyle: 'italic' }}>No transactions in this period.</div>
                            ) : (
                                <div style={{ border: '1px solid #f1f5f9', borderRadius: '10px', overflow: 'hidden' }}>
                                    {detailTransactionsForList.map((tx, i) => (
                                        <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderBottom: i < detailTransactionsForList.length - 1 ? '1px solid #f8fafc' : 'none', background: i % 2 === 0 ? '#fff' : '#fafafa' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                <div style={{ width: '40px', height: '32px', borderRadius: '7px', background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', fontWeight: 700, color: '#64748b' }}>
                                                    {tx.date.split('-').slice(1).reverse().join('/')}
                                                </div>
                                                <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: tx.type === 'SALE' ? '#dc2626' : tx.type === 'PAID' ? '#16a34a' : '#dc2626' }}>
                                                    {tx.type}
                                                </span>
                                            </div>
                                            <span style={{ fontWeight: 700, fontSize: '14px', color: tx.type === 'SALE' ? '#dc2626' : tx.type === 'PAID' ? '#16a34a' : '#dc2626' }}>
                                                {tx.type === 'SALE' ? '' : '-'}{fmt(tx.amount)}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div style={{ padding: '14px 24px', borderTop: '1px solid #f1f5f9', display: 'flex', justifyContent: 'flex-end' }}>
                            <button onClick={() => setDetailBuyer(null)}
                                style={{ padding: '8px 20px', borderRadius: '9px', background: '#1e293b', color: '#fff', border: 'none', fontWeight: 700, fontSize: '12px', cursor: 'pointer', textTransform: 'uppercase', letterSpacing: '0.04em', fontFamily: 'var(--font-sans)' }}>
                                {t('close')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <OpeningBalanceBreakdownModal
                isOpen={!!breakdownBuyer}
                onClose={() => setBreakdownBuyer(null)}
                buyer={breakdownBuyer}
                appliedFrom={appliedFrom}
                sales={sales}
                payments={payments}
                fmt={fmt}
                lang={lang}
            />
        </div>
    );
};

export default Reports;
