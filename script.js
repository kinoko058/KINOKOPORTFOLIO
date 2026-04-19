let portfolioList = [];
const defaultPortfolio = [
    {
        asset: 'SOL', cgId: 'solana', fallbackId: 'SOL',
        entries: [
            { id: 'sol_backpack', amount: 4.144972, buyPrice: 0, location: 'Backpack' },
            { id: 'sol_seeker_stake', amount: 1.12, buyPrice: 0, location: 'Seeker', type: 'staking' },
            { id: 'sol_seeker', amount: 0.03, buyPrice: 0, location: 'Seeker' }
        ]
    },
    {
        asset: 'PI', cgId: 'pi-network', fallbackId: 'PI',
        entries: [
            { id: 'pi_bitget', amount: 76, buyPrice: 0, location: 'Bitget' },
            { id: 'pi_network', amount: 693, buyPrice: 0, location: 'Pi Network' }
        ]
    },
    {
        asset: 'USSI', cgId: '', fallbackId: '', isStable: true,
        entries: [{ id: 'ussi_meta', amount: 3.93, buyPrice: 150, location: 'MetaMask' }]
    },
    {
        asset: 'sUSSI', cgId: '', fallbackId: '', isStable: true,
        entries: [{ id: 'sussi_meta', amount: 241, buyPrice: 150, location: 'MetaMask' }]
    },
    {
        asset: 'sSOSO', cgId: '', fallbackId: '',
        entries: [{ id: 'ssoso_meta', amount: 88.21, buyPrice: 0, location: 'MetaMask' }]
    },
    {
        asset: 'DOGE', cgId: 'dogecoin', fallbackId: 'DOGE',
        entries: [{ id: 'doge_gmo', amount: 766, buyPrice: 0, location: 'GMOコイン' }]
    },
    {
        asset: 'USDC', cgId: 'usd-coin', fallbackId: 'USDC', isStable: true,
        entries: [{ id: 'usdc_seeker', amount: 446, buyPrice: 150, location: 'Seeker' }]
    },
    {
        asset: 'SKR', cgId: '', fallbackId: '',
        entries: [{ id: 'skr_seeker', amount: 5000, buyPrice: 0, location: 'Seeker' }]
    },
    {
        asset: 'WLD', cgId: 'worldcoin', fallbackId: 'WLD',
        entries: [{ id: 'world_world', amount: 114.72, buyPrice: 0, location: 'WORLD' }]
    }
];

const colors = ['#60a5fa', '#818cf8', '#c084fc', '#f472b6', '#fb923c', '#fbbf24', '#34d399', '#2dd4bf', '#ef4444'];

let pieChartInstance = null;
let historyChartInstance = null;
let previousSessionTotal = null;
let assetHistory = []; // 総資産履歴 [ {timestamp, totalJPY, totalUSD}, ... ] max 100
let assetChangeHistory = []; // 変更履歴 [ {timestamp, asset, before, after, diff}, ... ] max 100
let miniChartData = {}; // 7D推移 { symbol: [prices...] }
let fetchedPricesChange24h = {}; // 24h価格変動率 { symbol: percentage }
let currentUsdJpy = 150;
let isBalanceHidden = false;
let currentTotalJPY = 0;
let isWalletEditMode = false;

document.addEventListener('DOMContentLoaded', () => {
    if (typeof initParallax === 'function') initParallax();
    initApp();
});

function checkResetQuery() {
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('reset') === 'true') {
        localStorage.clear();
        console.log('LocalStorage has been cleared via reset query parameter.');
        window.location.href = window.location.pathname; 
    }
}

async function initApp() {
    checkResetQuery();
    restoreLocalState();
    setupConverter();
    setupBalanceToggle();
    setupDrawer();
    setupModal();

    const loadingIndicator = document.getElementById('loadingIndicator');
    let prices = {};

    try {
        // 初回ロード時にフェッチ
        const [_, fetchedPrices] = await Promise.all([
            fetchExchangeRate(),
            fetchPricesMulti()
        ]);
        prices = fetchedPrices;
    } catch (e) {
        console.error('APIエラー:', e);
    } finally {
        if(loadingIndicator) loadingIndicator.style.display = 'none';
        playCyberSound('startup');
    }

    renderDashboard(prices);
    
    // 30秒間隔で価格を更新し、不要な描画を回避
    setInterval(async () => {
        const latestPrices = await fetchPricesMulti();
        updateOnlyPrices(latestPrices);
    }, 30000);
    
    // 起動時および5分ごとに保存
    setTimeout(saveCurrentTotalAsset, 1000); // 描画直後
    setInterval(saveCurrentTotalAsset, 300000); // 5分ごと
}

function saveData(key, value) {
    if (value === null || value === undefined) value = "";
    localStorage.setItem(key, value);
}

function loadData(key) {
    const val = localStorage.getItem(key);
    return val === null ? "" : val;
}

function updateOnlyPrices(apiPrices = {}) {
    const parents = document.querySelectorAll('.parent-row');
    let needRecalc = false;
    parents.forEach(pRow => {
        const asset = pRow.getAttribute('data-asset');
        const price = apiPrices[asset];
        
        // 手動上書き中かチェック
        const isOverridden = loadData(`override_${asset}`) === 'true';

        if (price !== undefined && !isOverridden) {
            const input = pRow.querySelector('.parent-price-input');
            if (input) {
                if (parseFloat(input.value) !== parseFloat(price)) {
                    input.value = price;
                    needRecalc = true;
                }
            }
        }
    });
    if (needRecalc) recalculateFromInputs(false);
}

function restoreLocalState() {
    const savedTotal = loadData('crypto_portfolio_last_total');
    if (savedTotal !== "") previousSessionTotal = parseFloat(savedTotal);

    const savedAssetHistory = loadData('crypto_asset_history');
    if (savedAssetHistory !== "") {
        try { assetHistory = JSON.parse(savedAssetHistory); } catch(e) {}
    }

    const savedChangeHistory = loadData('crypto_asset_change_history');
    if (savedChangeHistory !== "") {
        try { assetChangeHistory = JSON.parse(savedChangeHistory); } catch(e) {}
    }

    const savedPortfolio = loadData('crypto_portfolio_list');
    if (savedPortfolio !== "") {
        try { 
            portfolioList = JSON.parse(savedPortfolio); 
            // 欠損したデフォルト資産の復旧処理 (失われた初期セットをリストに再追加)
            defaultPortfolio.forEach(defAsset => {
                if (!portfolioList.find(p => p.asset === defAsset.asset)) {
                    portfolioList.push(JSON.parse(JSON.stringify(defAsset)));
                }
            });
        } catch(e) { portfolioList = [...defaultPortfolio]; }
    } else {
        portfolioList = [...defaultPortfolio];
    }

    portfolioList.forEach(parent => {
        parent.entries.forEach(item => {
            const keyPrefix = parent.entries.length === 1 ? parent.asset : `${parent.asset}_${item.id}`;
            
            const savedAmount = loadData(`${keyPrefix}_amount`);
            if (savedAmount !== "") item.amount = parseFloat(savedAmount);

            const savedBuyPrice = loadData(`${keyPrefix}_avg`);
            if (savedBuyPrice !== "") item.buyPrice = parseFloat(savedBuyPrice);

            const savedLocation = loadData(`${keyPrefix}_location`);
            if (savedLocation !== "") item.location = savedLocation;
        });
    });

    const hiddenState = loadData('crypto_balance_hidden');
    if (hiddenState === 'true') isBalanceHidden = true;

    // BTCキャッシュの復旧
    const btcRateEl = document.getElementById('btcJpyRate');
    if (btcRateEl) btcRateEl.innerText = loadData('api_cache_btc_jpy') || '¥---,---,---';
    const btcChangeEl = document.getElementById('btcChangeRate');
    if (btcChangeEl) btcChangeEl.innerHTML = loadData('api_cache_btc_change') || '';
    const btcUsdEl = document.getElementById('btcUsdRate');
    if (btcUsdEl) btcUsdEl.innerText = loadData('api_cache_btc_usd') || '($---,---)';
}

async function fetchExchangeRate() {
    try {
        const res = await fetch('https://open.er-api.com/v6/latest/USD');
        if (res.ok) {
            const data = await res.json();
            if (data?.rates?.JPY) {
                currentUsdJpy = data.rates.JPY;
                saveData('api_cache_usd_jpy', currentUsdJpy);
            }
        } else {
            console.error(`為替APIエラー: Status ${res.status} ${res.statusText}`);
        }
    } catch (e) {
        console.error('為替API Fetch失敗 (ネットワークエラー/CORS):', e);
        if (e.name === 'TypeError') {
            console.warn('ヒント: CORSエラーや混合コンテンツ、もしくはネットワーク接続が原因の可能性があります。');
        }
        const cached = loadData('api_cache_usd_jpy');
        if (cached !== "") currentUsdJpy = parseFloat(cached);
    }
    const rateEl = document.getElementById('usdJpyRate');
    if (rateEl) rateEl.innerText = currentUsdJpy.toFixed(2);
}

async function fetchPricesMulti() {
    let fetchedPrices = {};
    const btcRateEl = document.getElementById('btcJpyRate');

    try {
        // 動的にCoinGecko IDリストを作成
        const cgIds = [];
        portfolioList.forEach(p => {
            let id = p.cgId ? p.cgId.trim() : '';
            if (p.asset === 'USSI' || p.asset === 'sUSSI') id = 'usd-coin';
            if (id !== '' && !cgIds.includes(id)) cgIds.push(id);
        });
        
        // Bitcoinを常時追加
        if (!cgIds.includes('bitcoin')) cgIds.push('bitcoin');
        
        const idsQuery = cgIds.join(',');
        const response = await fetch(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=jpy&ids=${idsQuery}&order=market_cap_desc&per_page=100&page=1&sparkline=true&price_change_percentage=24h`);
        
        if (!response.ok) return fetchedPrices;

        const data = await response.json();

        // 逆引きマップの作成
        const idToSymbolsMap = {};
        portfolioList.forEach(p => { 
            let id = p.cgId ? p.cgId.trim() : '';
            if (p.asset === 'USSI' || p.asset === 'sUSSI') id = 'usd-coin';
            if (id) {
                if (!idToSymbolsMap[id]) idToSymbolsMap[id] = [];
                idToSymbolsMap[id].push(p.asset);
            }
        });
        idToSymbolsMap['bitcoin'] = ['BTC'];

        data.forEach(coin => {
            const symbols = idToSymbolsMap[coin.id] || [];
            
            // BTCヘッダー専用処理
            if (coin.id === 'bitcoin') {
                if (btcRateEl) {
                    const priceFormatted = '¥' + Math.floor(coin.current_price).toLocaleString();
                    btcRateEl.innerText = priceFormatted;
                    saveData('api_cache_btc_jpy', priceFormatted);
                }
                
                const btcChangeEl = document.getElementById('btcChangeRate');
                if (btcChangeEl) {
                    const btcChange = coin.price_change_percentage_24h;
                    let btcChangeHtml = '';
                    if(btcChange !== undefined && btcChange !== null) {
                        if (btcChange > 0) btcChangeHtml = `<span style="color: var(--positive);">↑+${btcChange.toFixed(2)}%</span>`;
                        else if (btcChange < 0) btcChangeHtml = `<span style="color: var(--negative);">↓${Math.abs(btcChange).toFixed(2)}%</span>`;
                        else btcChangeHtml = `<span style="color: var(--text-muted);">±0.00%</span>`;
                    }
                    btcChangeEl.innerHTML = btcChangeHtml;
                    saveData('api_cache_btc_change', btcChangeHtml);
                }
                
                const btcUsdEl = document.getElementById('btcUsdRate');
                if (btcUsdEl && currentUsdJpy > 0) {
                    const usdFormatted = '($' + Math.floor(coin.current_price / currentUsdJpy).toLocaleString() + ')';
                    btcUsdEl.innerText = usdFormatted;
                    saveData('api_cache_btc_usd', usdFormatted);
                }
            }

            symbols.forEach(symbol => {
                if (symbol && symbol !== 'BTC') { // 通常アセット
                    fetchedPrices[symbol] = coin.current_price;
                    fetchedPricesChange24h[symbol] = coin.price_change_percentage_24h;
                    if (coin.sparkline_in_7d && coin.sparkline_in_7d.price) {
                        miniChartData[symbol] = coin.sparkline_in_7d.price;
                    }
                    saveData(`api_cache_${symbol}`, coin.current_price);
                }
            });
        });

    } catch (e) { 
        console.error('CoinGecko Fetch失敗:', e);
        // キャッシュからBTCのみ復元
        if (btcRateEl) btcRateEl.innerText = loadData('api_cache_btc_jpy') || '¥---,---,---';
        const btcChangeEl = document.getElementById('btcChangeRate');
        if (btcChangeEl) btcChangeEl.innerHTML = loadData('api_cache_btc_change') || '';
        const btcUsdEl = document.getElementById('btcUsdRate');
        if (btcUsdEl) btcUsdEl.innerText = loadData('api_cache_btc_usd') || '($---,---)';
    }
    return fetchedPrices;
}

function setupConverter() {
    const convJpy = document.getElementById('convJpy');
    const convUsd = document.getElementById('convUsd');
    if(!convJpy || !convUsd) return;

    convJpy.addEventListener('input', (e) => {
        const jpy = parseFloat(e.target.value) || 0;
        convUsd.value = (jpy / currentUsdJpy).toFixed(4);
    });
    convUsd.addEventListener('input', (e) => {
        const usd = parseFloat(e.target.value) || 0;
        convJpy.value = Math.floor(usd * currentUsdJpy);
    });
}

function setupBalanceToggle() {
    const btn = document.getElementById('toggleBalanceBtn');
    if(!btn) return;
    updateToggleIcon(btn);
    btn.addEventListener('click', () => {
        isBalanceHidden = !isBalanceHidden;
        saveData('crypto_balance_hidden', isBalanceHidden);
        updateToggleIcon(btn);
        playCyberSound('click');
        recalculateFromInputs(false); 
    });
}

function updateToggleIcon(btn) {
    if (isBalanceHidden) {
        btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`;
    } else {
        btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
    }
}

function setupDrawer() {
    const btn = document.getElementById('hamburgerBtn');
    const closeBtn = document.getElementById('closeDrawerBtn');
    const drawer = document.getElementById('chartDrawer');
    if (!btn || !closeBtn || !drawer) return;

    function closeDrawer() {
        drawer.classList.remove('show');
        document.body.classList.remove('drawer-open');
    }

    btn.addEventListener('click', () => {
        drawer.classList.add('show');
        document.body.classList.add('drawer-open');
        playCyberSound('open');
        // Resume mini charts robustly
        setTimeout(() => {
            window.dispatchEvent(new Event('resize'));
        }, 300); // 300ms is standard for CSS transition to finish
    });
    closeBtn.addEventListener('click', () => {
        closeDrawer();
        playCyberSound('close');
    });
    drawer.addEventListener('click', (e) => {
        if (e.target === drawer) {
            closeDrawer();
            playCyberSound('close');
        }
    });

    const editWalletBtn = document.getElementById('toggleWalletEditBtn');
    if (editWalletBtn) {
        editWalletBtn.addEventListener('click', () => {
            if (isWalletEditMode) {
                // Save changes
                const inputs = document.querySelectorAll('.wallet-edit-loc');
                inputs.forEach(input => {
                    const id = input.getAttribute('data-id');
                    const newLoc = input.value.trim();
                    for (const parent of portfolioList) {
                        for (const entry of parent.entries) {
                            if (entry.id === id) {
                                entry.location = newLoc;
                                const keyPrefix = parent.entries.length === 1 ? parent.asset : `${parent.asset}_${id}`;
                                saveData(`${keyPrefix}_location`, newLoc);
                            }
                        }
                    }
                    // Sync main table input
                    const mainUIInput = document.querySelector(`.child-item[data-id="${id}"] .child-loc-input`);
                    if (mainUIInput) mainUIInput.value = newLoc;
                });
                isWalletEditMode = false;
                editWalletBtn.innerHTML = '✏️ Edit';
                recalculateFromInputs(false);
            } else {
                // Enter edit mode
                isWalletEditMode = true;
                editWalletBtn.innerHTML = '💾 Save';
                recalculateFromInputs(false);
            }
        });
    }
}

function setupModal() {
    const modal = document.getElementById('addAssetModal');
    const openBtn = document.getElementById('addAssetBtn');
    const closeBtn = document.getElementById('closeModalBtn');
    const submitBtn = document.getElementById('submitAddAsset');

    if (!modal || !openBtn || !closeBtn || !submitBtn) return;

    openBtn.onclick = () => {
        modal.classList.add('show');
        playCyberSound('open');
    };
    closeBtn.onclick = () => {
        modal.classList.remove('show');
        playCyberSound('close');
    };
    window.onclick = (e) => { 
        if (e.target === modal) {
            modal.classList.remove('show');
            playCyberSound('close');
        }
    };

    submitBtn.onclick = () => {
        const symbol = document.getElementById('newAssetSymbol').value.trim().toUpperCase();
        const cgId = document.getElementById('newAssetCgId').value.trim().toLowerCase();

        if (!symbol) {
            alert('Ticker Symbolを入力してください。');
            return;
        }

        addCustomAsset(symbol, cgId);
        modal.classList.remove('show');
        playCyberSound('success');
        
        // Reset inputs
        document.getElementById('newAssetSymbol').value = '';
        document.getElementById('newAssetCgId').value = '';
    };
}

function addCustomAsset(symbol, cgId) {
    if (portfolioList.some(p => p.asset === symbol)) {
        alert('その銘柄は既に追加されています。');
        return;
    }

    const newAsset = {
        asset: symbol,
        cgId: cgId,
        fallbackId: symbol,
        entries: [
            { id: `${symbol.toLowerCase()}_1`, amount: 0, buyPrice: 0, location: '', type: 'manual' }
        ]
    };

    portfolioList.push(newAsset);
    saveData('crypto_portfolio_list', JSON.stringify(portfolioList));
    
    // APIフェッチを挟んで再描画
    fetchPricesMulti().then(prices => renderDashboard(prices));
}

function showConfirmModal(message, onConfirm) {
    const modal = document.getElementById('confirmModal');
    if (!modal) return;
    
    document.getElementById('confirmMessage').innerText = message;
    const okBtn = document.getElementById('confirmOkBtn');
    const cancelBtn = document.getElementById('confirmCancelBtn');
    
    // Clear old listeners by cloning
    const newOk = okBtn.cloneNode(true);
    okBtn.parentNode.replaceChild(newOk, okBtn);
    const newCancel = cancelBtn.cloneNode(true);
    cancelBtn.parentNode.replaceChild(newCancel, cancelBtn);
    
    newOk.onclick = () => {
        modal.classList.remove('show');
        playCyberSound('delete');
        onConfirm();
    };
    newCancel.onclick = () => {
        modal.classList.remove('show');
        playCyberSound('click');
    };
    
    modal.classList.add('show');
    playCyberSound('open');
}

function deleteAsset(symbol) {
    showConfirmModal(`${symbol} を削除しますか？`, () => {
        portfolioList = portfolioList.filter(p => p.asset !== symbol);
        saveData('crypto_portfolio_list', JSON.stringify(portfolioList));
        renderDashboard({}); // 即時再描画
    });
}

function toggleChangeBreakdown(event) {
    if (event) event.stopPropagation();
    const tooltip = document.getElementById('changeBreakdown');
    if (!tooltip) return;
    
    if (tooltip.classList.contains('show')) {
        tooltip.classList.remove('show');
    } else {
        updateChangeBreakdown();
        tooltip.classList.add('show');
    }
}

function updateChangeBreakdown() {
    const list = document.getElementById('breakdownList');
    if (!list) return;
    
    let drivers = [];
    
    portfolioList.forEach(parent => {
        const changePct = fetchedPricesChange24h[parent.asset];
        if (changePct !== undefined && changePct !== 0) {
            const pRow = document.querySelector(`.parent-row[data-asset="${parent.asset}"]`);
            if (pRow) {
                const totalJPY = parseFloat(pRow.querySelector('.jpy-total-val').innerText.replace(/,/g, '')) || 0;
                // Calculate JPY contribution to the drop/gain
                const contribution = totalJPY * (changePct / (100 + changePct));
                
                drivers.push({
                    asset: parent.asset,
                    pct: changePct,
                    contribution: contribution
                });
            }
        }
    });
    
    let gainers = drivers.filter(d => d.contribution > 0).sort((a, b) => b.contribution - a.contribution);
    let losers = drivers.filter(d => d.contribution < 0).sort((a, b) => a.contribution - b.contribution);
    
    if (drivers.length === 0) {
        list.innerHTML = `<div style="font-size: 0.8rem; color: var(--text-muted); padding: 0.5rem 0; text-align:center;">変動データがありません</div>`;
        return;
    }
    
    let html = '';
    
    if (gainers.length > 0) {
        html += `<div style="font-size:0.75rem; color:var(--positive); margin-bottom:0.4rem; border-bottom:1px solid rgba(16,185,129,0.2); padding-bottom:0.2rem;">上昇要因 (Gainers)</div>`;
        html += gainers.map(d => `
            <div class="breakdown-asset">
                <span class="breakdown-asset-name">${d.asset} <span style="font-size:0.7rem; opacity:0.6;">(+${d.pct.toFixed(2)}%)</span></span>
                <span class="breakdown-asset-val" style="color:var(--positive);">+¥${Math.floor(d.contribution).toLocaleString()}</span>
            </div>
        `).join('');
    }
    
    if (losers.length > 0) {
        if (gainers.length > 0) html += `<div style="margin-top:0.8rem;"></div>`;
        html += `<div style="font-size:0.75rem; color:var(--negative); margin-bottom:0.4rem; border-bottom:1px solid rgba(244,63,94,0.2); padding-bottom:0.2rem;">下落要因 (Losers)</div>`;
        html += losers.map(d => `
            <div class="breakdown-asset">
                <span class="breakdown-asset-name">${d.asset} <span style="font-size:0.7rem; opacity:0.6;">(${d.pct.toFixed(2)}%)</span></span>
                <span class="breakdown-asset-val" style="color:var(--negative);">¥${Math.ceil(d.contribution).toLocaleString()}</span>
            </div>
        `).join('');
    }
    
    list.innerHTML = html;
}

function formatObscured(valueStr) { return isBalanceHidden ? "****" : valueStr; }

function renderDashboard(apiPrices = {}) {
    const tbody = document.getElementById('assetTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';
    
    const chartConfigs = [];
    const chartContainer = document.getElementById('drawerChartsContainer');

    portfolioList.forEach((parent, index) => {
        let apiPrice = apiPrices[parent.asset];
        let isApiTarget = (parent.cgId && parent.cgId !== ''); 
        let isApiActuallyFetched = (apiPrice !== undefined);

        const savedValue = loadData(`${parent.asset}_price`);
        const apiCache = loadData(`api_cache_${parent.asset}`);
        const isOverridden = loadData(`override_${parent.asset}`) === 'true';

        let price = 0;
        if (isApiTarget && !isOverridden) {
            if (isApiActuallyFetched) {
                price = apiPrice;
            } else {
                price = apiCache !== "" ? parseFloat(apiCache) : 0;
            }
        } else {
            price = savedValue !== "" ? parseFloat(savedValue) : 0;
        }

        let isApiFetched = isApiTarget;
        const color = colors[index % colors.length];
        
        const changeVal = fetchedPricesChange24h[parent.asset];
        let changeHtml = `<span class="change-24h trend-neutral" style="font-size:0.9rem;">—</span>`;
        if (isApiFetched && changeVal !== undefined && changeVal !== null) {
            if (changeVal > 0) {
                changeHtml = `<span class="change-24h trend-up" style="font-weight:700;">↑ +${changeVal.toFixed(1)}%</span>`;
            } else if (changeVal < 0) {
                changeHtml = `<span class="change-24h trend-down" style="font-weight:700;">↓ ${Math.abs(changeVal).toFixed(1)}%</span>`;
            }
        }

        const hasMiniChart = isApiFetched && miniChartData[parent.asset] && miniChartData[parent.asset].length > 0;
        
        // Parent Row
        const trParent = document.createElement('tr');
        trParent.className = 'parent-row';
        trParent.setAttribute('data-asset', parent.asset);

        // Apply dynamic border colors based on 24h change
        if (isApiFetched && changeVal !== undefined && changeVal !== null) {
            if (changeVal > 0) trParent.classList.add('border-positive');
            else if (changeVal < 0) trParent.classList.add('border-negative');
        }

        const priceInputStyle = 'background: rgba(255,255,255,0.05); border: 1px dashed rgba(255,255,255,0.3); padding: 0.2rem 0.5rem; border-radius: 4px; font-size: 1.05rem; font-weight: 600; color: #E6EDF3; width: 100px; outline: none;';

        trParent.innerHTML = `
            <td>
                <div class="symbol-name">
                    <div class="symbol-icon" style="color: ${color}; box-shadow: 0 0 12px ${color}40;">${parent.asset.substring(0, 1)}</div>
                    <div style="display: flex; flex-direction: column; align-items: flex-start; width: 100%;">
                        <div style="display:flex; align-items:center; cursor: pointer; user-select: none;" 
                             onclick="toggleChildRow('${parent.asset}', this)">
                            <span style="font-size: 1.25rem; font-weight: 700; color: #E6EDF3;">${parent.asset}</span>
                            ${!isApiTarget ? '<span class="status-badge manual-badge" title="手動入力" style="margin-left: 0.5rem;">⚠️</span>' : '<span class="status-badge api-badge" style="margin-left: 0.5rem;">API</span>'}
                            <div class="toggle-chevron">▼</div>
                            <button class="delete-asset-btn" onclick="event.stopPropagation(); deleteAsset('${parent.asset}')" title="削除">🗑️</button>
                        </div>
                    </div>
                </div>
            </td>
            <td>
                <div style="display: flex; flex-direction: column; align-items: flex-start; gap: 0.2rem;">
                    <span style="margin-bottom: 0.1rem;">${changeHtml}</span>
                    <div style="display: flex; align-items: center; gap: 0.25rem;">
                        <span style="font-family: var(--font-mono); font-size: 1.15rem; font-weight: 700; color: #E6EDF3;">¥</span>
                        <input type="number" id="${parent.asset.toLowerCase()}Input" class="manual-price-input parent-price-input" 
                                data-asset="${parent.asset}" data-color="${color}" value="${price}" placeholder="—" step="any" min="0" 
                                style="${priceInputStyle}">
                        <button class="sync-api-btn ${isOverridden ? 'show' : ''}" data-asset="${parent.asset}" title="API価格に同期">🔄</button>
                        ${!isApiTarget ? '<span style="font-size:0.85rem; opacity:0.5; margin-left:0.2rem;">✏️</span>' : ''}
                    </div>
                    <span class="usd-price-display" style="font-family: var(--font-mono); font-size: 0.9rem; color: var(--text-muted); opacity: 0.8;">$0.00</span>
                </div>
            </td>
            <td>
                <div class="holding-info-container" style="display: flex; flex-direction: column; text-align: left; gap: 0.4rem;">
                    <div style="display: flex; align-items: baseline; gap: 0.5rem;">
                        <span style="font-size: 0.8rem; color: var(--text-muted); min-width: 4rem;">枚数：</span>
                        <span class="parent-amount-display" style="color: rgba(230,237,243,0.9); font-family: var(--font-mono); font-weight: 600; font-size: 1.05rem;">0</span>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 0.1rem;">
                        <span style="font-size: 0.8rem; color: var(--text-muted);">保有額：</span>
                        <div style="display: flex; align-items: baseline; gap: 0.6rem; flex-wrap: wrap;">
                            <span style="font-family: var(--font-mono); font-size: 1.25rem; font-weight: 700; color: #E6EDF3; text-shadow: 0 0 10px rgba(255,255,255,0.15);">¥<span class="jpy-total-val" style="display:inline-block;">0</span></span>
                            <span class="pnl-val pnl-text-neutral" style="font-size: 0.85rem; font-weight: 600;">±¥0</span>
                        </div>
                    </div>
                </div>
            </td>
            <td>
                <div style="display: flex; flex-direction: column; align-items: flex-start;">
                    <div class="share-text share-text-${parent.asset}" style="font-weight: 600; font-size: 1rem; color: #E6EDF3; margin-bottom: 0.3rem;">--%</div>
                    <div class="share-bar-bg" style="width: 100%; max-width: 90px; height: 4px; background: rgba(255,255,255,0.1); border-radius: 2px;"><div class="share-bar-fill share-fill-${parent.asset}" style="background-color: ${color}; width: 0%; height: 100%; border-radius: 2px;"></div></div>
                </div>
            </td>
        `;
        tbody.appendChild(trParent);

        // Child Wrapper Row
        const trChild = document.createElement('tr');
        trChild.className = 'child-wrapper-row';
        
        let childrenHtml = '';
        parent.entries.forEach(item => {
            const keyPrefix = parent.entries.length === 1 ? parent.asset : `${parent.asset}_${item.id}`;
            const stakingHtml = item.type === 'staking' ? '<span class="staking-badge">Staking</span>' : '';
            childrenHtml += `
                <div class="child-item" data-id="${item.id}" data-keyprefix="${keyPrefix}">
                    <div class="child-item-col child-item-loc" style="flex: 1.2;">
                        <label>保管場所</label>
                        <div style="display:flex; align-items:center; width: 100%;">
                            <input type="text" class="input-elegant child-loc-input" value="${item.location || ''}" placeholder="ウォレット名..." style="flex: 1; font-size: 0.95rem; padding: 0.5rem; text-align: left; min-width: 0; width: 100%;">
                            ${stakingHtml}
                        </div>
                    </div>
                    <div class="child-item-col child-item-price" style="flex: 1;">
                        <label>平均取得単価(¥)</label>
                        <input type="number" class="input-elegant child-buy-input" value="${item.buyPrice || 0}" step="any" min="0" style="width: 100%; font-size: 0.95rem; padding: 0.5rem; text-align: left;">
                    </div>
                    <div class="child-item-col child-item-amount" style="flex: 1;">
                        <label>保有枚数</label>
                        <input type="number" class="input-elegant child-amount-input" value="${item.amount}" step="any" min="0" style="width: 100%; font-size: 0.95rem; padding: 0.5rem; text-align: left;">
                    </div>
                    <div class="child-item-col child-item-pnl" style="flex: 1; display:flex; flex-direction:column; align-items: flex-start; justify-content:flex-end;">
                        <label>損益 (P/L)</label>
                        <div class="child-pnl-val pnl-text-neutral" style="font-size: 1.05rem; font-weight: 600; margin-top: 0.5rem;">±0</div>
                    </div>

                    <!-- History Section -->
                    <div class="history-section">
                        <div class="history-header">
                            <h4>取引履歴 / メモ</h4>
                            <button class="add-hist-btn" onclick="toggleHistForm('${keyPrefix}')">＋ 履歴追加</button>
                        </div>
                        
                        <div id="hist-form-${keyPrefix}" class="hist-form" style="display:none;">
                            <input type="date" id="hist-date-${keyPrefix}" class="hist-input" value="${new Date().toISOString().split('T')[0]}">
                            <select id="hist-type-${keyPrefix}" class="hist-input">
                                <option value="buy">🟢 購入</option>
                                <option value="sell">🔴 売却</option>
                                <option value="airdrop">🎁 エアドロ</option>
                                <option value="other">🔄 その他</option>
                            </select>
                            <input type="number" id="hist-amt-${keyPrefix}" class="hist-input" placeholder="枚数..." step="any">
                            <input type="text" id="hist-memo-${keyPrefix}" class="hist-input" placeholder="メモ(取引所など)...">
                            <button class="add-hist-btn" onclick="addHistRecord('${keyPrefix}')">保存</button>
                        </div>

                        <div id="hist-list-${keyPrefix}" class="hist-list">
                            <!-- JSで描画 -->
                            ${renderHistoryItems(keyPrefix)}
                        </div>
                    </div>
                </div>
            `;
        });

        trChild.innerHTML = `
            <td colspan="4" style="padding: 0; border: none;">
                <div id="child-wrapper-${parent.asset}" style="display: none;" class="accordion-mask"></div>
                <div class="child-container" id="child-container-${parent.asset}">
                    ${childrenHtml}
                </div>
            </td>
        `;
        tbody.appendChild(trChild);
        
        if (hasMiniChart) {
            chartConfigs.push({ asset: parent.asset, color: color, data: miniChartData[parent.asset] });
        }
    });

    if (chartContainer) {
        if (window.miniCharts) {
            window.miniCharts.forEach(c => c.destroy());
        }
        window.miniCharts = [];

        chartContainer.innerHTML = chartConfigs.map(c => `
            <div style="flex: 1; min-width: 140px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.05); border-radius: 8px; padding: 0.8rem; text-align: center;">
                <div style="font-size: 0.9rem; font-weight: 600; color: ${c.color}; margin-bottom: 0.6rem;">${c.asset}</div>
                <div style="position: relative; height: 60px;"><canvas id="mc-${c.asset}"></canvas></div>
            </div>
        `).join('');

        chartConfigs.forEach(c => {
            const ctxEl = document.getElementById(`mc-${c.asset}`);
            if (!ctxEl) return;
            const ctx = ctxEl.getContext('2d');
            const chart = new Chart(ctx, {
                type: 'line',
                data: { labels: c.data.map((_, i) => i), datasets: [{ data: c.data, borderColor: c.color, backgroundColor: 'transparent', borderWidth: 2, tension: 0.3, pointRadius: 0, fill: false }] },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { enabled: false } }, scales: { x: { display: false }, y: { display: false } }, layout: { padding: 2 } }
            });
            window.miniCharts.push(chart);
        });
    }

    document.querySelectorAll('.child-item').forEach(child => {
        const keyPrefix = child.getAttribute('data-keyprefix');
        const amtInput = child.querySelector('.child-amount-input');
        const buyInput = child.querySelector('.child-buy-input');
        const locInput = child.querySelector('.child-loc-input');

        if (amtInput) {
            amtInput.value = loadData(`${keyPrefix}_amount`) || amtInput.value;
            amtInput.addEventListener('input', (e) => {
                saveData(`${keyPrefix}_amount`, e.target.value);
                recalculateFromInputs(false);
            });
        }
        if (buyInput) {
            buyInput.value = loadData(`${keyPrefix}_avg`) || buyInput.value;
            buyInput.addEventListener('input', (e) => {
                saveData(`${keyPrefix}_avg`, e.target.value);
                recalculateFromInputs(false);
            });
        }
        if (locInput) {
            locInput.value = loadData(`${keyPrefix}_location`) || locInput.value;
            locInput.addEventListener('input', (e) => {
                saveData(`${keyPrefix}_location`, e.target.value);
                recalculateFromInputs(false);
            });
        }
    });

    portfolioList.forEach(parent => {
        const inputId = `${parent.asset.toLowerCase()}Input`;
        const inputEl = document.getElementById(inputId);
        const pRow = inputEl ? inputEl.closest('.parent-row') : null;
        const syncBtn = pRow ? pRow.querySelector('.sync-api-btn') : null;
        
        if (inputEl) {
            inputEl.addEventListener('input', (e) => {
                const asset = parent.asset;
                const isApi = (parent.cgId && parent.cgId !== '');
                if (isApi) {
                    saveData(`override_${asset}`, 'true');
                    if (syncBtn) syncBtn.classList.add('show');
                }
                saveData(`${asset}_price`, e.target.value);
                recalculateFromInputs(false);
            });
        }

        if (syncBtn) {
            syncBtn.addEventListener('click', () => {
                const asset = parent.asset;
                saveData(`override_${asset}`, 'false');
                syncBtn.classList.remove('show');
                const apiCache = loadData(`api_cache_${asset}`);
                if (apiCache !== "" && inputEl) {
                    inputEl.value = apiCache;
                    recalculateFromInputs(false);
                }
            });
        }
    });

    document.querySelectorAll('.child-wrapper-row').forEach(row => {
        const wrap = row.querySelector('.accordion-mask');
        if(wrap) wrap.style.display = 'none';
    });

    recalculateFromInputs(false); 
    renderChangeHistory();
}

function toggleChildRow(asset, el) {
    const wrap = document.getElementById(`child-wrapper-${asset}`);
    const container = document.getElementById(`child-container-${asset}`);
    const chevron = el.querySelector('.toggle-chevron');
    
    if (wrap && wrap.style.display === 'none') {
        wrap.style.display = 'block';
    }
    
    if (container) container.classList.toggle('open');
    if (chevron) chevron.classList.toggle('open');
}

// --- History Management ---

function renderHistoryItems(keyPrefix) {
    const history = JSON.parse(loadData(`${keyPrefix}_history`) || "[]");
    if (history.length === 0) {
        return `<div style="font-size: 0.8rem; color: var(--text-muted); opacity: 0.6; padding: 0.5rem;">履歴はありません</div>`;
    }

    return history.sort((a,b) => new Date(b.date) - new Date(a.date)).map((item, idx) => {
        let badgeClass = "badge-other";
        let typeText = "その他";
        if (item.type === "buy") { badgeClass = "badge-buy"; typeText = "購入"; }
        else if (item.type === "sell") { badgeClass = "badge-sell"; typeText = "売却"; }
        else if (item.type === "airdrop") { badgeClass = "badge-airdrop"; typeText = "エアドロ"; }

        return `
            <div class="hist-item">
                <span class="hist-date">${item.date}</span>
                <span class="hist-badge ${badgeClass}">${typeText}</span>
                <span class="hist-amt">${item.amount > 0 ? '+' : ''}${item.amount}</span>
                <span class="hist-memo">${item.memo || ''}</span>
                <button class="hist-del-btn" onclick="deleteHistRecord('${keyPrefix}', ${idx})" title="削除">🗑️</button>
            </div>
        `;
    }).join('');
}

function toggleHistForm(keyPrefix) {
    const form = document.getElementById(`hist-form-${keyPrefix}`);
    if (form) form.style.display = (form.style.display === 'none') ? 'grid' : 'none';
}

function addHistRecord(keyPrefix) {
    const date = document.getElementById(`hist-date-${keyPrefix}`).value;
    const type = document.getElementById(`hist-type-${keyPrefix}`).value;
    const amt = parseFloat(document.getElementById(`hist-amt-${keyPrefix}`).value) || 0;
    const memo = document.getElementById(`hist-memo-${keyPrefix}`).value.trim();

    if (amt === 0 && memo === "") return;

    const history = JSON.parse(loadData(`${keyPrefix}_history`) || "[]");
    history.push({ date, type, amount: amt, memo, id: Date.now() });
    saveData(`${keyPrefix}_history`, JSON.stringify(history));

    // UIを更新
    const list = document.getElementById(`hist-list-${keyPrefix}`);
    if (list) list.innerHTML = renderHistoryItems(keyPrefix);
    
    // フォームをリセットして閉じる
    document.getElementById(`hist-amt-${keyPrefix}`).value = "";
    document.getElementById(`hist-memo-${keyPrefix}`).value = "";
    toggleHistForm(keyPrefix);
}

function deleteHistRecord(keyPrefix, index) {
    showConfirmModal("この履歴を削除しますか？", () => {
        const history = JSON.parse(loadData(`${keyPrefix}_history`) || "[]");
        
        // ソート順の関係でindexがズレる可能性があるため、正しい順序で処理
        const sorted = history.sort((a,b) => new Date(b.date) - new Date(a.date));
        const targetId = sorted[index].id;
        
        const newHistory = history.filter(item => item.id !== targetId);
        saveData(`${keyPrefix}_history`, JSON.stringify(newHistory));

        const list = document.getElementById(`hist-list-${keyPrefix}`);
        if (list) list.innerHTML = renderHistoryItems(keyPrefix);
    });
}


function recalculateFromInputs(shouldSaveToLocal = true) {
    let newTotal = 0;
    let totalPnlJpy = 0;
    let portfolioRiskContext = { totalValue: 0, stablecoinTotal: 0, assets: [] };
    let walletMap = {}; 

    const chartLabels = [];
    const chartData = [];
    const chartColors = [];

    // Pass 1: Accumulate total values
    const parentPassData = {}; // asset -> { totalAmt, totalVal, totalPnl }
    const parents = document.querySelectorAll('.parent-row');
    
    parents.forEach(pRow => {
        const asset = pRow.getAttribute('data-asset');
        const priceInput = pRow.querySelector('.parent-price-input');
        const price = parseFloat(priceInput.value) || 0;
        const color = priceInput.getAttribute('data-color');
        
        let pAmt = 0; let pVal = 0; let pPnl = 0;
        
        const childContainer = document.getElementById(`child-container-${asset}`);
        if(childContainer) {
            const children = childContainer.querySelectorAll('.child-item');
            children.forEach(child => {
                const id = child.getAttribute('data-id');
                const amt = parseFloat(child.querySelector('.child-amount-input').value) || 0;
                const buy = parseFloat(child.querySelector('.child-buy-input').value) || 0;
                const loc = child.querySelector('.child-loc-input').value.trim() || 'Unassigned';
                
                const lineVal = amt * price;
                const linePnl = (price - buy) * amt;
                
                pAmt += amt;
                pVal += lineVal;
                pPnl += linePnl;
                newTotal += lineVal;
                totalPnlJpy += linePnl;

                if (!walletMap[loc]) walletMap[loc] = { total: 0, assets: {} };
                walletMap[loc].total += lineVal;
                
                if (!walletMap[loc].assets[asset]) walletMap[loc].assets[asset] = { value: 0, amount: 0 };
                walletMap[loc].assets[asset].value += lineVal;
                walletMap[loc].assets[asset].amount += amt;

                const baseParent = portfolioList.find(p => p.asset === asset);
                if(baseParent) {
                    const baseEntry = baseParent.entries.find(e => e.id === id);
                    if(baseEntry) {
                        baseEntry.amount = amt;
                        baseEntry.buyPrice = buy;
                        baseEntry.location = loc === 'Unassigned' ? '' : loc;
                    }
                }

                // Child PnL UI
                const pnlEl = child.querySelector('.child-pnl-val');
                if (isBalanceHidden) {
                    pnlEl.innerText = "****";
                    pnlEl.className = 'child-pnl-val pnl-text-neutral';
                } else if (linePnl > 0) {
                    pnlEl.innerText = `+¥${Math.floor(linePnl).toLocaleString()}`;
                    pnlEl.className = 'child-pnl-val pnl-text-positive';
                } else if (linePnl < 0) {
                    pnlEl.innerText = `-¥${Math.abs(Math.floor(linePnl)).toLocaleString()}`;
                    pnlEl.className = 'child-pnl-val pnl-text-negative';
                } else {
                    pnlEl.innerText = "±0";
                    pnlEl.className = 'child-pnl-val pnl-text-neutral';
                }
            });
        }
        
        parentPassData[asset] = { pAmt, pVal, pPnl, price, color };
        
        if (shouldSaveToLocal) {
            saveData(`${asset}_price`, price);
        }

        if (pVal > 0) {
            chartLabels.push(asset); chartData.push(pVal); chartColors.push(color);
            portfolioRiskContext.totalValue += pVal;
            const bp = portfolioList.find(p => p.asset === asset);
            if (bp && bp.isStable) portfolioRiskContext.stablecoinTotal += pVal;
            else if (bp) portfolioRiskContext.assets.push({ symbol: asset, value: pVal });
        }
    });

    // Pass 2: Set percentages and parent UI text
    parents.forEach(pRow => {
        const asset = pRow.getAttribute('data-asset');
        const d = parentPassData[asset];
        
        pRow.querySelector('.parent-amount-display').innerText = Number(d.pAmt.toFixed(6));
        
        const priceUsd = (d.price / currentUsdJpy).toFixed(4);
        pRow.querySelector('.usd-price-display').innerText = isBalanceHidden ? "****" : `$${priceUsd}`;
        pRow.querySelector('.jpy-total-val').innerText = isBalanceHidden ? "****" : Math.floor(d.pVal).toLocaleString();

        if (pRow.querySelector('.parent-price-input').hasAttribute('readonly') === false) {
            // No need to format the input itself, but if we had a separate display span we'd format it here.
            // When input is manually modified, the value stays inside the input.
        }

        const pnlEl = pRow.querySelector('.pnl-val');
        if (isBalanceHidden) {
            pnlEl.innerText = "****";
            pnlEl.className = 'pnl-val pnl-text-neutral';
        } else if (d.pPnl > 0) {
            pnlEl.innerText = `+¥${Math.floor(d.pPnl).toLocaleString()}`;
            pnlEl.className = 'pnl-val pnl-text-positive';
        } else if (d.pPnl < 0) {
            pnlEl.innerText = `-¥${Math.abs(Math.floor(d.pPnl)).toLocaleString()}`;
            pnlEl.className = 'pnl-val pnl-text-negative';
        } else {
            pnlEl.innerText = "±0";
            pnlEl.className = 'pnl-val pnl-text-neutral';
        }

        const sharePct = newTotal > 0 ? ((d.pVal / newTotal) * 100) : 0;
        const fillBar = pRow.querySelector(`.share-fill-${asset}`);
        const textBar = pRow.querySelector(`.share-text-${asset}`);
        if(fillBar && textBar) {
            fillBar.style.width = `${sharePct}%`;
            textBar.innerText = `${sharePct.toFixed(1)}% of Portfolio`;
        }
    });

    const totalJpyStr = Math.floor(newTotal).toLocaleString();
    const totalUsdStr = (newTotal / currentUsdJpy).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    
    document.getElementById('totalBalance').innerText = formatObscured(totalJpyStr);
    const totalUsdEl = document.getElementById('totalBalanceUsd');
    if (totalUsdEl) totalUsdEl.innerText = formatObscured(totalUsdStr);

    currentTotalJPY = newTotal; // 履歴用途に保持

    renderPieChart(chartLabels, chartData, chartColors);
    updateDifferenceDisplay(newTotal);
    updateGrandTotalPnl(totalPnlJpy);
    renderWalletDistribution(walletMap);
    renderRiskAnalysis(portfolioRiskContext);

    if (shouldSaveToLocal) {
        saveData('crypto_portfolio_last_total', newTotal);
        // assetHistoryの定常保存は saveCurrentTotalAsset() に任せる
    }
    
    // 現在の最新の数字もチャートに即時反映させるため描画
    renderHistoryChart();
}

function updateDifferenceDisplay(currentTotal) {
    const diffContainer = document.getElementById('balanceDifference');
    if (!diffContainer) return;

    if (previousSessionTotal === null) {
        diffContainer.classList.add('hidden');
        return;
    }
    diffContainer.classList.remove('hidden');

    const diff = currentTotal - previousSessionTotal;
    const percentage = previousSessionTotal > 0 ? (diff / previousSessionTotal) * 100 : 0;
    const diffUsd = (diff / currentUsdJpy).toFixed(2);

    diffContainer.className = 'balance-difference'; 

    const diffAmountEl = document.getElementById('diffAmount');
    const diffPercentageEl = document.getElementById('diffPercentage');

    // Market Mood Injection
    if (diff > 0) {
        document.body.classList.remove('market-down', 'market-crash');
        document.body.classList.add('market-up');
        
        // パチンコ風レインボー (Jackpot) PRE-TRIGGER: +10% or more
        if (percentage >= 10) {
            showJackpotPushButton();
        } else {
            document.body.classList.remove('market-jackpot');
            hideJackpotUI();
        }
    } else if (diff < 0) {
        document.body.classList.remove('market-up', 'market-jackpot');
        hideJackpotUI();
        document.body.classList.add('market-down');
        
        // 大下落 (Market Crash) Trigger: -7% or more
        if (percentage <= -7) {
            document.body.classList.add('market-crash');
        } else {
            document.body.classList.remove('market-crash');
        }
    } else {
        document.body.classList.remove('market-up', 'market-down', 'market-crash', 'market-jackpot');
    }

    if (isBalanceHidden) {
        diffContainer.classList.add('diff-neutral');
        diffAmountEl.innerText = "****";
        diffPercentageEl.innerText = "(****%)";
        return;
    }

    let formattedDiff = Math.abs(Math.floor(diff)).toLocaleString();
    let formattedPercentage = Math.abs(percentage).toFixed(2);

    if (diff > 0) {
        diffContainer.classList.add('diff-positive');
        diffAmountEl.innerText = `＋${formattedDiff}円 (+$${diffUsd})`;
        diffPercentageEl.innerText = `（+${formattedPercentage}%）`;
    } else if (diff < 0) {
        diffContainer.classList.add('diff-negative');
        diffAmountEl.innerText = `－${formattedDiff}円 (-$${Math.abs(diffUsd)})`;
        diffPercentageEl.innerText = `（-${formattedPercentage}%）`;
    } else {
        diffContainer.classList.add('diff-neutral');
        diffAmountEl.innerText = `±0円 ($0.00)`;
        diffPercentageEl.innerText = `（±0.00%）`;
    }
}

function updateGrandTotalPnl(pnlAmount) {
    const pnlContainer = document.getElementById('grandTotalPnl');
    const pnlAmountEl = document.getElementById('totalPnlAmount');
    if (!pnlContainer || !pnlAmountEl) return;

    pnlContainer.classList.remove('hidden');

    if (isBalanceHidden) {
        pnlContainer.classList.remove('diff-positive', 'diff-negative');
        pnlContainer.classList.add('diff-neutral');
        pnlAmountEl.innerText = "****";
        return;
    }

    const formattedPnl = Math.abs(Math.floor(pnlAmount)).toLocaleString();
    pnlContainer.classList.remove('diff-positive', 'diff-negative', 'diff-neutral');

    if (pnlAmount > 0) {
        pnlContainer.classList.add('diff-positive');
        pnlAmountEl.innerText = `+¥${formattedPnl}`;
    } else if (pnlAmount < 0) {
        pnlContainer.classList.add('diff-negative');
        pnlAmountEl.innerText = `-¥${formattedPnl}`;
    } else {
        pnlContainer.classList.add('diff-neutral');
        pnlAmountEl.innerText = `±¥0`;
    }
}

function renderWalletDistribution(walletMap) {
    const container = document.getElementById('walletDistributionContainer');
    if (!container) return;
    
    let html = '';
    
    if (isWalletEditMode) {
        portfolioList.forEach(parent => {
            parent.entries.forEach(item => {
                const locName = item.location.trim() || '';
                const isUnassigned = locName === '';
                const unassignedClass = isUnassigned ? 'wallet-unassigned' : '';
                
                html += `
                    <div class="wallet-edit-row">
                        <div class="wallet-edit-label">
                            <span>${parent.asset} <span style="opacity:0.5; font-size: 0.75rem;">(${item.amount})</span></span>
                            ${isUnassigned ? '<span class="wallet-unassigned-text">⚠️ Unassigned</span>' : ''}
                        </div>
                        <input type="text" class="wallet-edit-loc ${unassignedClass}" data-id="${item.id}" data-symbol="${parent.asset}" value="${locName}" placeholder="e.g. Backpack, Phantom...">
                    </div>
                `;
            });
        });
        container.innerHTML = html;
        return;
    }

    const entries = Object.entries(walletMap).sort((a,b) => b[1].total - a[1].total);
    
    // Total value across all wallets
    let absoluteTotal = 0;
    entries.forEach(e => absoluteTotal += e[1].total);
    
    if (entries.length === 0) {
        container.innerHTML = `<div class="no-history-msg">No wallets found</div>`;
        return;
    }

    entries.forEach(([name, value]) => {
        const valStr = isBalanceHidden ? '****' : `¥${Math.floor(value.total).toLocaleString()}`;
        const pctStr = absoluteTotal > 0 ? ((value.total / absoluteTotal) * 100).toFixed(1) + '%' : '0%';
        const isUnassigned = name === 'Unassigned';
        const unassignedMark = isUnassigned ? ' ⚠️' : '';
        
        let subHtml = `<div class="wallet-breakdown" style="display:none; padding: 0.5rem; margin-top: 0.5rem; background: rgba(0,0,0,0.2); border-radius: 4px;">`;
        const assetEntries = Object.entries(value.assets).sort((a,b) => b[1].value - a[1].value);
        assetEntries.forEach(([aSym, aData]) => {
            const aValStr = isBalanceHidden ? '****' : `¥${Math.floor(aData.value).toLocaleString()}`;
            const fmtAmt = Number.isInteger(aData.amount) ? aData.amount : parseFloat(aData.amount.toFixed(4));
            const aAmtStr = isBalanceHidden ? '****' : `${fmtAmt}`;
            const aPctStr = value.total > 0 ? ((aData.value / value.total) * 100).toFixed(1) + '%' : '0%';
            subHtml += `<div style="display:flex; justify-content:space-between; align-items:center; font-size:0.85rem; padding: 0.3rem 0; color: #fff; border-bottom: 1px dashed rgba(255,255,255,0.05);">
                <span style="flex:1; font-weight: 500;">${aSym} <span style="opacity: 0.6; font-size: 0.75rem; font-weight: normal;">(${aPctStr})</span></span>
                <span style="flex:1; text-align:center; font-family:var(--font-mono); font-size:0.8rem; color:#fff;">${aAmtStr} <span style="font-size:0.65rem; opacity:0.6">${aSym}</span></span>
                <span style="flex:1; text-align:right; font-weight: 500;">${aValStr}</span>
            </div>`;
        });
        subHtml += `</div>`;
        
        html += `
            <div class="wallet-item" style="cursor: pointer; flex-direction: column; align-items: stretch; ${isUnassigned ? 'border-color: rgba(244, 63, 94, 0.3);' : ''}" onclick="const b = this.querySelector('.wallet-breakdown'); b.style.display = b.style.display === 'none' ? 'block' : 'none';">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <div class="wallet-name" style="${isUnassigned ? 'color: var(--negative);' : ''}">👛 ${name}${unassignedMark} <span style="font-size: 0.75rem; opacity: 0.6; margin-left: 0.3rem;">${pctStr}</span></div>
                    <div class="wallet-value">${valStr}</div>
                </div>
                ${subHtml}
            </div>
        `;
    });
    container.innerHTML = html;
}

function renderRiskAnalysis(context) {
    const container = document.getElementById('riskAnalysisContainer');
    if (!container) return;
    
    let html = '';
    let hasRisk = false;

    if (context.totalValue === 0) {
        container.innerHTML = `<div class="no-history-msg">Not enough asset data</div>`;
        return;
    }

    // 1. Concentration Risk (Non-stable > 50%)
    context.assets.forEach(asset => {
        const ratio = asset.value / context.totalValue;
        if (ratio > 0.5) {
            hasRisk = true;
            html += `
                <div class="risk-alert-item">
                    <div class="risk-icon">⚠️</div>
                    <div>
                        <div class="risk-text-main">Concentration Risk</div>
                        <div class="risk-text-sub">${asset.symbol} is taking up ${(ratio * 100).toFixed(1)}% of your portfolio. High risk if market crashes.</div>
                    </div>
                </div>
            `;
        }
    });

    // 2. Low Stablecoin Reserve (< 10%)
    const stableRatio = context.stablecoinTotal / context.totalValue;
    if (stableRatio < 0.10) {
        hasRisk = true;
        html += `
            <div class="risk-alert-item">
                <div class="risk-icon">🛡️</div>
                <div>
                    <div class="risk-text-main">Low Stablecoin Reserve</div>
                    <div class="risk-text-sub">Only ${(stableRatio * 100).toFixed(1)}% in stables. You may not have enough cash ready for dip purchasing.</div>
                </div>
            </div>
        `;
    }

    if (!hasRisk) {
        html = `
            <div class="risk-safe-item">
                <div class="risk-icon">✅</div>
                <div class="risk-text-main" style="margin-bottom:0; color: inherit;">Well Balanced Portfolio</div>
            </div>
        `;
    }
    
    container.innerHTML = html;
}

function renderPieChart(labels, data, colors) {
    const ctx = document.getElementById('portfolioChart').getContext('2d');
    const noDataMsg = document.getElementById('noDataMessage');
    const canvas = document.getElementById('portfolioChart');
    const legendContainer = document.getElementById('customChartLegend');
    
    if (data.length === 0) { 
        if (pieChartInstance) { pieChartInstance.destroy(); pieChartInstance = null; }
        noDataMsg.style.display = 'block'; 
        canvas.style.display = 'none'; 
        if (legendContainer) legendContainer.innerHTML = '';
        return; 
    } else { 
        noDataMsg.style.display = 'none'; 
        canvas.style.display = 'block'; 
    }

    const bgColors = colors.map(c => {
        let hex = c.replace('#', '');
        if (hex.length === 3) hex = hex.split('').map(x => x+x).join('');
        let r = parseInt(hex.substring(0,2), 16);
        let g = parseInt(hex.substring(2,4), 16);
        let b = parseInt(hex.substring(4,6), 16);
        return `rgba(${r}, ${g}, ${b}, 0.15)`;
    });
    
    // 完全に新しく作るのではなく、ある場合は差分更新して描画コストを落とす
    if (pieChartInstance) {
        pieChartInstance.data.labels = labels;
        pieChartInstance.data.datasets[0].data = data;
        pieChartInstance.data.datasets[0].backgroundColor = bgColors;
        pieChartInstance.data.datasets[0].borderColor = colors;
        pieChartInstance.update();
    } else {
        pieChartInstance = new Chart(ctx, {
            type: 'pie',
            data: {
                labels: labels,
                datasets: [{
                    data: data, 
                    backgroundColor: bgColors, 
                    borderWidth: 3, 
                    borderColor: colors, 
                    hoverOffset: 6
                }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: 'rgba(8, 5, 18, 0.95)', titleFont: { family: 'Outfit', size: 13 }, bodyFont: { family: 'Space Grotesk', size: 14 },
                        padding: 12, cornerRadius: 12,
                        callbacks: {
                            label: function(context) {
                                if (isBalanceHidden) return " ****";
                                let label = context.label || '';
                                if (label) label += ': ';
                                if (context.parsed !== null) label += new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY' }).format(context.parsed);
                                return label;
                            }
                        }
                    }
                }
            }
        });
    }

    // Render Custom Legend
    if (legendContainer) {
        let html = '';
        const total = data.reduce((a,b)=>a+b,0);
        labels.forEach((label, i) => {
            const val = data[i];
            const pct = total > 0 ? ((val/total)*100).toFixed(1) : 0;
            const color = colors[i];
            
            // Wait for Chart.js animation frame or metadata availability
            let isHidden = false;
            if (pieChartInstance && pieChartInstance.getDatasetMeta(0) && pieChartInstance.getDatasetMeta(0).data[i]) {
                isHidden = pieChartInstance.getDatasetMeta(0).data[i].hidden;
            }
            const opacity = isHidden ? 0.3 : 1;
            html += `
                <div class="custom-legend-item" data-index="${i}" style="display: flex; align-items: center; justify-content: flex-start; cursor: pointer; opacity: ${opacity}; transition: opacity 0.2s;">
                    <span style="color: ${color}; font-size: 1.3rem; margin-right: 0.6rem; text-shadow: 0 0 10px ${color}; line-height: 1;">★</span>
                    <span style="color: rgba(255,255,255,0.9); font-size: 0.9rem; font-family: var(--font-mono); width: 45px; text-align: left;">${pct}%</span>
                    <span style="color: #a1a1aa; font-size: 0.9rem; font-weight: 500;">${label}</span>
                </div>
            `;
        });
        legendContainer.innerHTML = html;
        
        legendContainer.querySelectorAll('.custom-legend-item').forEach(item => {
            item.addEventListener('click', (e) => {
                const index = parseInt(e.currentTarget.getAttribute('data-index'));
                pieChartInstance.toggleDataVisibility(index);
                pieChartInstance.update();
                renderPieChart(labels, data, colors); // Refresh custom legend opacities
            });
        });
    }
}

function renderHistoryChart() {
    const ctxEl = document.getElementById('historyChart');
    if (!ctxEl) return;
    const ctx = ctxEl.getContext('2d');
    const noMsg = document.getElementById('noHistoryDataMessage');

    // 最新の現在値をチャートに出す（日次でまとめる）
    let renderData = [...assetHistory];
    
    if (currentTotalJPY > 0) {
        const now = new Date();
        const dateKey = `${now.getFullYear()}/${String(now.getMonth()+1).padStart(2,'0')}/${String(now.getDate()).padStart(2,'0')}`;
        // もし履歴に今日のが無ければ一時的に追加、あれば今日のを現在値で上書きして見せる
        if (renderData.length === 0 || renderData[renderData.length - 1].timestamp !== dateKey) {
            renderData.push({ timestamp: dateKey, totalJPY: currentTotalJPY });
        } else {
            renderData[renderData.length - 1].totalJPY = currentTotalJPY;
        }
    }

    if (renderData.length < 1) {
        if (historyChartInstance) { historyChartInstance.destroy(); historyChartInstance = null; }
        noMsg.style.display = 'block'; ctxEl.style.display = 'none';
        return;
    } else {
        noMsg.style.display = 'none'; ctxEl.style.display = 'block';
    }

    const labels = renderData.map(h => h.timestamp);
    const data = isBalanceHidden ? renderData.map(() => 0) : renderData.map(h => h.totalJPY);

    if (historyChartInstance) {
        historyChartInstance.data.labels = labels;
        historyChartInstance.data.datasets[0].data = data;
        historyChartInstance.data.datasets[0].pointRadius = renderData.length === 1 ? 4 : 2;
        historyChartInstance.update();
        return;
    }

    // Glowing cyan line
    historyChartInstance = new Chart(ctx, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: 'Total Asset (JPY)',
                data: data,
                borderColor: '#81e6d9',           // Cyan
                backgroundColor: 'transparent',
                borderWidth: 2,
                pointBackgroundColor: '#81e6d9',
                pointBorderColor: '#000',
                pointRadius: renderData.length === 1 ? 4 : 2,
                pointHoverRadius: 6,
                fill: false,
                tension: 0.3
            }]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: 'rgba(8, 5, 18, 0.95)', titleFont: { family: 'Outfit', size: 13 }, bodyFont: { family: 'Space Grotesk', size: 14 },
                    callbacks: {
                        title: function(context) { return context[0].label; },
                        label: function(context) {
                            if (isBalanceHidden) return " ****";
                            return "¥" + context.parsed.y.toLocaleString();
                        }
                    }
                }
            },
            scales: {
                x: { 
                    grid: { display: false }, 
                    ticks: { 
                        color: '#a1a1aa', font: { family: 'Space Grotesk', size: 10 },
                        maxTicksLimit: 6,
                        callback: function(val, index) { 
                            const ts = this.getLabelForValue(val);
                            // YYYY/MM/DD の MM/DD 部分だけ表示する
                            if (ts && ts.length >= 10) {
                                return ts.substring(5, 10);
                            }
                            return ts;
                        }
                    } 
                },
                y: { 
                    grid: { color: 'rgba(255,255,255,0.05)' }, 
                    ticks: { 
                        color: '#a1a1aa', font: { family: 'Space Grotesk', size: 11 }, 
                        callback: function(val) { return isBalanceHidden ? "****" : "¥" + val.toLocaleString(); } 
                    } 
                }
            }
        }
    });

    // Chart.js glowing trick manually implemented via config plugin or straightforward shadow context setup
    // Chart.js natively does not support robust shadow, but we can set context shadow in an animation plugin if needed
}

function saveCurrentTotalAsset() {
    if (currentTotalJPY === 0) return;
    const now = new Date();
    // 日足にするため時間部は切り捨てる
    const timestamp = `${now.getFullYear()}/${String(now.getMonth()+1).padStart(2,'0')}/${String(now.getDate()).padStart(2,'0')}`;
    const totalUSD = currentTotalJPY / currentUsdJpy;

    // 同じ日の場合は上書きする
    if (assetHistory.length > 0) {
        const last = assetHistory[assetHistory.length - 1];
        if (last.timestamp === timestamp) {
            last.totalJPY = currentTotalJPY;
            last.totalUSD = totalUSD;
            localStorage.setItem('crypto_asset_history', JSON.stringify(assetHistory));
            renderHistoryChart();
            return;
        }
    }

    assetHistory.push({ timestamp, totalJPY: currentTotalJPY, totalUSD });
    if (assetHistory.length > 100) assetHistory.shift();

    localStorage.setItem('crypto_asset_history', JSON.stringify(assetHistory));
    renderHistoryChart();
}

function recordAssetChange(asset, before, after, diff) {
    const now = new Date();
    const timestamp = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
    
    assetChangeHistory.unshift({ timestamp, asset, before, after, diff }); // newest first
    if (assetChangeHistory.length > 100) assetChangeHistory.pop();
    
    localStorage.setItem('crypto_asset_change_history', JSON.stringify(assetChangeHistory));
    renderChangeHistory();
}

function recordLocationChange(asset, before, after) {
    const now = new Date();
    const timestamp = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
    
    // Track location movements securely formatted as strings in the diff parameter
    const msg = `Moved: ${before} → ${after}`;
    assetChangeHistory.unshift({ timestamp, asset, before: 'Loc', after: 'Loc', diff: msg }); 
    if (assetChangeHistory.length > 100) assetChangeHistory.pop();
    
    localStorage.setItem('crypto_asset_change_history', JSON.stringify(assetChangeHistory));
    renderChangeHistory();
}

function renderChangeHistory() {
    const list = document.getElementById('assetChangeHistoryList');
    if (!list) return;

    list.innerHTML = '';
    
    if (assetChangeHistory.length === 0) {
        list.innerHTML = `<div class="no-history-msg">No changes recorded yet</div>`;
        return;
    }

    assetChangeHistory.forEach(item => {
        // Handle Location specific text formatting via string checking for 'Moved'
        if (typeof item.diff === 'string' && item.diff.startsWith('Moved')) {
            const div = document.createElement('div');
            div.className = 'history-item';
            div.innerHTML = `
                <div><div class="history-time">[${item.timestamp}]</div></div>
                <div class="history-details">
                    <div class="history-title">${item.asset}</div>
                    <div class="history-diff" style="font-size: 0.85rem; font-weight: 500; font-family: var(--font-sans); color: var(--text-muted);">${item.diff}</div>
                </div>
            `;
            list.appendChild(div);
        } else {
            const isPositive = item.diff > 0;
            const diffSign = isPositive ? '+' : '';
            const diffClass = isPositive ? 'history-diff-positive' : 'history-diff-negative';
            
            const div = document.createElement('div');
            div.className = 'history-item';
            div.innerHTML = `
                <div><div class="history-time">[${item.timestamp}]</div></div>
                <div class="history-details">
                    <div class="history-title">${item.asset}</div>
                    <div class="history-diff ${diffClass}">${diffSign}${Number(item.diff).toLocaleString(undefined, { maximumFractionDigits: 4 })}</div>
                </div>
            `;
            list.appendChild(div);
        }
    });
}

function initParallax() {
    let ticking = false;
    document.addEventListener('mousemove', (e) => {
        if (!ticking) {
            window.requestAnimationFrame(() => {
                const x = (e.clientX / window.innerWidth - 0.5) * 100; // -50 to 50
                const y = (e.clientY / window.innerHeight - 0.5) * 100;
                document.documentElement.style.setProperty('--mouse-x', `${x}px`);
                document.documentElement.style.setProperty('--mouse-y', `${y}px`);
                ticking = false;
            });
            ticking = true;
        }
    }, {passive: true});
    // スマホでのスクロール時の強烈なカクツキ（SVGの高速再計算）を防ぐため、touchmoveによるモバイルパララックスは無効化します
}

// --- Cyber Sound Engine (Web Audio API) ---
let audioCtx = null;
let isMuted = localStorage.getItem('crypto_sound_muted') === 'true';

// 詳細設定の初期化
let soundSettings = {
    nav: localStorage.getItem('sound_pref_nav') !== 'false',
    navVol: parseInt(localStorage.getItem('sound_vol_nav')) || 2, // 1, 2, 3
    int: localStorage.getItem('sound_pref_int') !== 'false',
    intVol: parseInt(localStorage.getItem('sound_vol_int')) || 2,
    sys: localStorage.getItem('sound_pref_sys') !== 'false',
    sysVol: parseInt(localStorage.getItem('sound_vol_sys')) || 2
};

function initAudio() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
}

function playCyberSound(type) {
    if (isMuted) return;

    let category = '';
    if (['open', 'close'].includes(type)) category = 'nav';
    else if (['click', 'blip'].includes(type)) category = 'int';
    else if (['success', 'delete', 'startup', 'jackpot'].includes(type)) category = 'sys';

    if (category && !soundSettings[category]) return;

    initAudio();
    const now = audioCtx.currentTime;

    // 音量倍率の決定 (1: 0.25, 2: 0.6, 3: 1.0)
    const volLevel = category ? soundSettings[category + 'Vol'] : 2;
    const volMult = volLevel === 1 ? 0.3 : (volLevel === 2 ? 0.6 : 1.0);

    const createOsc = (freq, type = 'sine', gainVal = 0.1, duration = 0.1) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(gainVal * volMult, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        return { osc, gain };
    };

    if (type === 'blip') {
        const { osc } = createOsc(880, 'sine', 0.1, 0.05);
        osc.frequency.exponentialRampToValueAtTime(440, now + 0.05);
        osc.start(now);
        osc.stop(now + 0.05);
    } else if (type === 'click') {
        const { osc } = createOsc(1200, 'square', 0.02, 0.02);
        osc.start(now);
        osc.stop(now + 0.02);
    } else if (type === 'open') {
        const { osc } = createOsc(200, 'sine', 0.08, 0.3);
        osc.frequency.exponentialRampToValueAtTime(800, now + 0.3);
        osc.start(now);
        osc.stop(now + 0.3);
        // Sub oscillator for more "body"
        const sub = createOsc(100, 'triangle', 0.04, 0.3);
        sub.osc.start(now);
        sub.osc.stop(now + 0.3);
    } else if (type === 'close') {
        const { osc } = createOsc(600, 'sine', 0.05, 0.2);
        osc.frequency.exponentialRampToValueAtTime(150, now + 0.2);
        osc.start(now);
        osc.stop(now + 0.2);
    } else if (type === 'success') {
        const { osc: osc1 } = createOsc(523.25, 'sine', 0.1, 0.1); // C5
        const { osc: osc2 } = createOsc(659.25, 'sine', 0.1, 0.2); // E5
        const { osc: osc3 } = createOsc(783.99, 'sine', 0.1, 0.3); // G5
        osc1.start(now); osc1.stop(now + 0.1);
        osc2.start(now + 0.08); osc2.stop(now + 0.28);
        osc3.start(now + 0.16); osc3.stop(now + 0.46);
    } else if (type === 'delete') {
        const { osc } = createOsc(150, 'sawtooth', 0.08, 0.4);
        osc.frequency.linearRampToValueAtTime(40, now + 0.4);
        osc.start(now);
        osc.stop(now + 0.4);
        // Add noise/glitch
        const noise = audioCtx.createOscillator();
        const noiseGain = audioCtx.createGain();
        noise.type = 'square';
        noise.frequency.setValueAtTime(1, now);
        noise.frequency.linearRampToValueAtTime(100, now + 0.4);
        noiseGain.gain.setValueAtTime(0.05, now);
        noiseGain.gain.linearRampToValueAtTime(0, now + 0.4);
        noise.connect(noiseGain);
        noiseGain.connect(audioCtx.destination);
        noise.start(now);
        noise.stop(now + 0.4);
    } else if (type === 'startup') {
        const duration = 1.2;
        [220, 330, 440, 660].forEach((f, i) => {
            const { osc, gain } = createOsc(f, 'sine', 0.03, duration);
            gain.gain.setValueAtTime(0.001, now);
            gain.gain.exponentialRampToValueAtTime(0.05, now + 0.3);
            gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
            osc.frequency.exponentialRampToValueAtTime(f * 1.5, now + duration);
            osc.start(now + (i * 0.1));
            osc.stop(now + duration + (i * 0.1));
        });
    } else if (type === 'jackpot') {
        const duration = 0.8;
        const notes = [523.25, 659.25, 783.99, 1046.50, 1318.51, 1567.98];
        notes.forEach((f, i) => {
            const { osc, gain } = createOsc(f, 'sine', 0.04, duration - i * 0.1);
            osc.start(now + i * 0.08);
            osc.stop(now + i * 0.08 + 0.2);
            const { osc: ping } = createOsc(f * 2, 'sine', 0.02, 0.1);
            ping.start(now + i * 0.08);
            ping.stop(now + i * 0.08 + 0.1);
        });
    }
}

// ページロード時の初期化
document.addEventListener('DOMContentLoaded', () => {
    // 詳細サウンド設定の同期
    setupSoundToggles();
    setupVolumeSelectors();
    setupJackpotInteraction();

    // グローバルなクリック音のバインド（動的要素に対応）
    document.addEventListener('click', (e) => {
        const target = e.target.closest('button, .icon-btn, .exchange-rate-badge, .cyber-switch, .parent-row, .edit-icon');
        if (target) {
            // スイッチ自体が音を鳴らす設定になっている場合は二重に鳴らないように配慮
            if (target.classList.contains('cyber-switch')) return; 
            playCyberSound('click');
        }
    });
});

function setupSoundToggles() {
    const masterToggle = document.getElementById('sound-master-toggle');
    const toggles = {
        nav: document.getElementById('sound-nav-toggle'),
        int: document.getElementById('sound-int-toggle'),
        sys: document.getElementById('sound-sys-toggle')
    };

    // マスタートグルの初期化
    if (masterToggle) {
        masterToggle.checked = !isMuted;
        masterToggle.addEventListener('change', (e) => {
            isMuted = !e.target.checked;
            localStorage.setItem('crypto_sound_muted', isMuted);
            if (!isMuted) playCyberSound('startup');
        });
    }

    // 各個別トグルの初期化
    Object.keys(toggles).forEach(key => {
        const el = toggles[key];
        if (!el) return;

        // 保存された状態を反映
        el.checked = soundSettings[key];

        // 変更時の処理
        el.addEventListener('change', (e) => {
            soundSettings[key] = e.target.checked;
            localStorage.setItem(`sound_pref_${key}`, e.target.checked);
            
            if (e.target.checked && !isMuted) {
                if (key === 'nav') playCyberSound('open');
                if (key === 'int') playCyberSound('click');
                if (key === 'sys') playCyberSound('success');
            }
        });
    });
}

function setupVolumeSelectors() {
    const selectors = document.querySelectorAll('.vol-selector');
    selectors.forEach(sel => {
        const category = sel.dataset.category;
        const currentLevel = soundSettings[category + 'Vol'];
        
        // 初期UI反映
        sel.setAttribute('data-active', currentLevel);

        sel.addEventListener('pointerdown', (e) => {
            // 現在のレベルを取得してサイクル (1 -> 2 -> 3 -> 1)
            let currentLevel = soundSettings[category + 'Vol'];
            let newLevel = (currentLevel % 3) + 1;

            soundSettings[category + 'Vol'] = newLevel;
            localStorage.setItem(`sound_vol_${category}`, newLevel);
            sel.setAttribute('data-active', newLevel);
            
            // アニメーション用の視覚的フィードバック
            sel.classList.add('updating');
            setTimeout(() => sel.classList.remove('updating'), 150);

            // テスト再生
            if (category === 'nav') playCyberSound('open');
            else if (category === 'int') playCyberSound('click');
            else if (category === 'sys') playCyberSound('success');
        });
    });
}

// --- Space Jackpot Interaction & Animation ---

let jackpotParticles = [];
let jackpotAnimId = null;
let jackpotMysteryOriginals = {}; // 隠した残高の保存

function setupJackpotInteraction() {
    const pushBtn = document.getElementById('jackpotPushBtn');
    if (!pushBtn) return;

    pushBtn.addEventListener('click', () => {
        const container = document.getElementById('jackpotPushContainer');
        container.classList.remove('show');
        
        triggerFullJackpotCelebration();
    });
}

function showJackpotPushButton() {
    if (document.body.classList.contains('market-jackpot')) return;
    const container = document.getElementById('jackpotPushContainer');
    if (container && !container.classList.contains('show')) {
        container.classList.add('show');
        
        // 残高を「？？？」に隠す（PUSHするまでのお楽しみ）
        if (Object.keys(jackpotMysteryOriginals).length === 0) {
            const els = [
                { id: 'totalBalance', mask: '★★★' },
                { id: 'totalBalanceUsd', mask: '★★★' },
            ];
            els.forEach(({ id, mask }) => {
                const el = document.getElementById(id);
                if (el) {
                    jackpotMysteryOriginals[id] = el.innerText;
                    el.innerText = mask;
                    el.classList.add('mystery-text'); // Orbitronフォント + ネオン
                }
            });
        }
    }
}

function hideJackpotUI() {
    // 残高テキストを復元
    for (const [id, val] of Object.entries(jackpotMysteryOriginals)) {
        const el = document.getElementById(id);
        if (el) {
            el.innerText = val;
            el.classList.remove('mystery-text');
        }
    }
    jackpotMysteryOriginals = {};

    const container = document.getElementById('jackpotPushContainer');
    const overlay = document.getElementById('jackpotOverlay');
    if (container) container.classList.remove('show');
    if (overlay) {
        overlay.classList.remove('active');
        if (jackpotAnimId) {
            cancelAnimationFrame(jackpotAnimId);
            jackpotAnimId = null;
        }
    }
}

function triggerFullJackpotCelebration() {
    // PUSHボタンを消す
    const pushContainer = document.getElementById('jackpotPushContainer');
    if (pushContainer) pushContainer.classList.remove('show');

    // [BUG FIX] 金額の復元はここで行わない（暗転中にこっそり行う）

    // --- CRTテレビシャットダウン演出 ---
    // パーツ１: 白い跨光オーバーレイを作成
    const tvOverlay = document.createElement('div');
    tvOverlay.id = 'jackpotTvOff';
    Object.assign(tvOverlay.style, {
        position: 'fixed',
        top: '0', left: '0', width: '100%', height: '100%',
        background: 'radial-gradient(ellipse at center, #adfeff 0%, #ffffff 40%, #fff 100%)',
        zIndex: '20000',
        pointerEvents: 'none',
        opacity: '0',
        clipPath: 'inset(0 0 0 0)',
        transform: 'scaleY(1)',
        transition: 'none'
    });
    document.body.appendChild(tvOverlay);

    // パーツ１: 一瞬の白いフラッシュ
    requestAnimationFrame(() => {
        tvOverlay.style.opacity = '1';

        // パーツ２: CRTシュリンク（プツン）— 80ms後に画面が縮む
        setTimeout(() => {
            tvOverlay.style.transition = 'clip-path 0.25s cubic-bezier(0.8, 0, 1, 1), background 0.3s';
            tvOverlay.style.clipPath = 'inset(49.5% 0 49.5% 0)';
            tvOverlay.style.background = '#ffffff';

            // パーツ３: ラインが消えて真っ暗へ
            setTimeout(() => {
                tvOverlay.style.transition = 'background 0.15s';
                tvOverlay.style.background = '#000';
                tvOverlay.style.clipPath = 'inset(0 0 0 0)';

                // [BUG FIX] 画面が真っ暗になったタイミングで、こっそり金額を復元しておく
                for (const [id, val] of Object.entries(jackpotMysteryOriginals)) {
                    const el = document.getElementById(id);
                    if (el) {
                        el.innerText = val;
                        el.classList.remove('mystery-text');
                    }
                }
                jackpotMysteryOriginals = {};

                // パーツ４: ジャックポットサウンド + トップへ
                setTimeout(() => {
                    window.scrollTo({ top: 0, behavior: 'instant' });
                    document.body.classList.add('market-jackpot');
                    playCyberSound('jackpot');

                    // [FIX] スターシャワーをカード内で再始動する
                    initCosmicParticles('cardJackpotCanvas');

                    // パーツ５: 漆黒からフェードして画面が明るく
                    setTimeout(() => {
                        tvOverlay.style.transition = 'opacity 1.2s ease';
                        tvOverlay.style.opacity = '0';

                        setTimeout(() => {
                            tvOverlay.remove();
                        }, 1300);

                        // 10秒後に通常の画面へ
                        setTimeout(() => {
                            document.body.classList.remove('market-jackpot');
                        }, 10000);

                    }, 1500); // 1.5秒の漟谷黒を堕載

                }, 200); // 黒に変わるまで少し待つ

            }, 280); // CRTスクイーズが完了するまで

        }, 80); // 白い光が一瞬走る
    });
}

function initCosmicParticles(canvasId = 'jackpotCanvas') {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    
    // 親要素のサイズに合わせる（カード内の場合を考慮）
    const rect = canvas.parentElement.getBoundingClientRect();
    canvas.width = canvasId === 'jackpotCanvas' ? window.innerWidth : rect.width;
    canvas.height = canvasId === 'jackpotCanvas' ? window.innerHeight : rect.height;
    
    // 静止した星くず（宇宙背景）
    const bgStars = [];
    for (let i = 0; i < 200; i++) {
        bgStars.push({
            x: Math.random() * canvas.width,
            y: Math.random() * canvas.height,
            r: Math.random() * 1.5,
            a: Math.random()
        });
    }
    
    // ワープ航法パーティクル
    jackpotParticles = [];
    const count = 160;
    for (let i = 0; i < count; i++) {
        jackpotParticles.push({
            x: Math.random() * canvas.width,
            y: Math.random() * canvas.height,
            z: Math.random() * canvas.width,
            px: 0, py: 0
        });
    }

    // [NEW] 虹色のキラキラ星パーティクル
    const rainbowStars = [];
    for (let i = 0; i < 40; i++) {
        rainbowStars.push({
            x: Math.random() * canvas.width - canvas.width / 2,
            y: Math.random() * canvas.height - canvas.height / 2,
            z: Math.random() * canvas.width,
            size: Math.random() * 20 + 20,
            angle: Math.random() * 360,
            spin: (Math.random() - 0.5) * 5,
            hue: Math.random() * 360
        });
    }
    
    function draw() {
        // 深宇宙の暗い背景をフェード
        ctx.fillStyle = 'rgba(3, 2, 18, 0.25)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        
        // 背景の星くず（ネビュラ）
        bgStars.forEach(s => {
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(255,255,255,${s.a * 0.6})`;
            ctx.fill();
        });
        
        // ワープパーティクル
        const cx = canvas.width / 2;
        const cy = canvas.height / 2;
        ctx.lineCap = 'round';
        
        jackpotParticles.forEach(p => {
            p.z -= 18;
            if (p.z <= 0) p.z = canvas.width;
            
            const sx = (p.x - cx) * (canvas.width / p.z) + cx;
            const sy = (p.y - cy) * (canvas.width / p.z) + cy;
            
            if (p.px !== 0) {
                ctx.beginPath();
                ctx.moveTo(sx, sy);
                ctx.lineTo(p.px, p.py);
                const hue = (p.z / canvas.width) * 260 + 170; // 宇宙ブルー〜シアン
                ctx.strokeStyle = `hsla(${hue}, 90%, 75%, ${1 - p.z/canvas.width})`;
                ctx.lineWidth = (1 - p.z/canvas.width) * 4;
                ctx.stroke();
            }
            p.px = sx;
            p.py = sy;
        });

        // [NEW] 虹色の星を描画
        rainbowStars.forEach(s => {
            s.z -= 10;
            s.angle += s.spin;
            if (s.z <= 0) {
                s.z = canvas.width;
                s.hue = Math.random() * 360;
            }

            const scale = canvas.width / s.z;
            const sx = s.x * scale + cx;
            const sy = s.y * scale + cy;

            if (sx > 0 && sx < canvas.width && sy > 0 && sy < canvas.height) {
                ctx.save();
                ctx.translate(sx, sy);
                ctx.rotate(s.angle * Math.PI / 180);
                
                const opacity = Math.min(1, (1 - s.z/canvas.width) * 2);
                ctx.fillStyle = `hsla(${(s.hue + s.z/2) % 360}, 100%, 75%, ${opacity})`;
                ctx.shadowBlur = 15;
                ctx.shadowColor = ctx.fillStyle;
                ctx.font = `${s.size * scale * 0.5}px Arial`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('★', 0, 0);
                ctx.restore();
            }
        });
        
        jackpotAnimId = requestAnimationFrame(draw);
    }
    
    draw();
}

