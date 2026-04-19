const portfolioList = [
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
        entries: [
            { id: 'ussi_meta', amount: 3.93, buyPrice: 150, location: 'MetaMask' }
        ]
    },
    {
        asset: 'sUSSI', cgId: '', fallbackId: '', isStable: true,
        entries: [
            { id: 'sussi_meta', amount: 241, buyPrice: 150, location: 'MetaMask' }
        ]
    },
    {
        asset: 'sSOSO', cgId: '', fallbackId: '',
        entries: [
            { id: 'ssoso_meta', amount: 88.21, buyPrice: 0, location: 'MetaMask' }
        ]
    },
    {
        asset: 'DOGE', cgId: 'dogecoin', fallbackId: 'DOGE',
        entries: [
            { id: 'doge_gmo', amount: 766, buyPrice: 0, location: 'GMOコイン' }
        ]
    },
    {
        asset: 'USDC', cgId: 'usd-coin', fallbackId: 'USDC', isStable: true,
        entries: [
            { id: 'usdc_seeker', amount: 446, buyPrice: 150, location: 'Seeker' }
        ]
    },
    {
        asset: 'SKR', cgId: '', fallbackId: '',
        entries: [
            { id: 'skr_seeker', amount: 5000, buyPrice: 0, location: 'Seeker' }
        ]
    },
    {
        asset: 'WLD', cgId: 'worldcoin', fallbackId: 'WLD',
        entries: [
            { id: 'world_world', amount: 114.72, buyPrice: 0, location: 'WORLD' }
        ]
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

    try {
        // /coins/markets エンドポイントを使用して価格、騰落率、スパークラインを一括取得
        const response = await fetch('https://api.coingecko.com/api/v3/coins/markets?vs_currency=jpy&ids=solana,worldcoin,dogecoin,pi-network,usd-coin&order=market_cap_desc&per_page=100&page=1&sparkline=true&price_change_percentage=24h');
        
        if (!response.ok) {
            console.error(`CoinGecko APIエラー: Status ${response.status} ${response.statusText}`);
            return fetchedPrices; 
        }

        const data = await response.json();

        // 取得したデータをマッピング
        const idMap = {
            'solana': 'SOL',
            'worldcoin': 'WLD',
            'dogecoin': 'DOGE',
            'pi-network': 'PI',
            'usd-coin': 'USDC'
        };

        data.forEach(coin => {
            const symbol = idMap[coin.id];
            if (symbol) {
                fetchedPrices[symbol] = coin.current_price;
                fetchedPricesChange24h[symbol] = coin.price_change_percentage_24h;
                
                if (coin.sparkline_in_7d && coin.sparkline_in_7d.price) {
                    miniChartData[symbol] = coin.sparkline_in_7d.price;
                }
                
                // キャッシュ更新
                saveData(`api_cache_${symbol}`, coin.current_price);
            }
        });

    } catch (e) { 
        console.error('CoinGecko Fetch失敗:', e);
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
    }

    btn.addEventListener('click', () => drawer.classList.add('show'));
    closeBtn.addEventListener('click', closeDrawer);
    drawer.addEventListener('click', (e) => {
        if (e.target === drawer) closeDrawer();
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

        let price = 0;
        if (isApiTarget) {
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

        const isOverridden = loadData(`override_${parent.asset}`) === 'true';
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
                <div style="display: flex; flex-direction: column; text-align: left; gap: 0.3rem;">
                    <div style="display: grid; grid-template-columns: 5.5rem auto; align-items: center;">
                        <span style="font-size: 0.85rem; color: var(--text-muted);">保有枚数：</span>
                        <span class="parent-amount-display" style="color: rgba(230,237,243,0.9); font-family: var(--font-mono); font-weight: 600; font-size: 1.05rem;">0</span>
                    </div>
                    <div style="display: grid; grid-template-columns: 5.5rem auto; align-items: baseline;">
                        <span style="font-size: 0.85rem; color: var(--text-muted);">保有額　：</span>
                        <div style="display: flex; align-items: baseline; gap: 0.5rem;">
                            <span style="font-family: var(--font-mono); font-size: 1.3rem; font-weight: 700; color: #E6EDF3; text-shadow: 0 0 10px rgba(255,255,255,0.15);">¥<span class="jpy-total-val" style="display:inline-block;">0</span></span>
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
                        <div style="display:flex; align-items:center;">
                            <input type="text" class="input-elegant child-loc-input" value="${item.location || ''}" placeholder="ウォレット名..." style="width:100%; font-size: 0.95rem; padding: 0.5rem; text-align: left;">
                            ${stakingHtml}
                        </div>
                    </div>
                    <div class="child-item-col child-item-price" style="flex: 1;">
                        <label>平均取得単価(¥)</label>
                        <input type="number" class="input-elegant child-buy-input" value="${item.buyPrice || 0}" step="any" min="0" style="width:100%; font-size: 0.95rem; padding: 0.5rem; text-align: left;">
                    </div>
                    <div class="child-item-col child-item-amount" style="flex: 1;">
                        <label>保有枚数</label>
                        <input type="number" class="input-elegant child-amount-input" value="${item.amount}" step="any" min="0" style="width:100%; font-size: 0.95rem; padding: 0.5rem; text-align: left;">
                    </div>
                    <div class="child-item-col child-item-pnl" style="flex: 1; display:flex; flex-direction:column; justify-content:flex-end;">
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
            new Chart(ctx, {
                type: 'line',
                data: { labels: c.data.map((_, i) => i), datasets: [{ data: c.data, borderColor: c.color, borderWidth: 2, tension: 0.3, pointRadius: 0 }] },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { enabled: false } }, scales: { x: { display: false }, y: { display: false } }, layout: { padding: 2 } }
            });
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
    if (!confirm("この履歴を削除しますか？")) return;
    const history = JSON.parse(loadData(`${keyPrefix}_history`) || "[]");
    
    // ソート順の関係でindexがズレる可能性があるため、正しい順序で処理
    const sorted = history.sort((a,b) => new Date(b.date) - new Date(a.date));
    const targetId = sorted[index].id;
    
    const newHistory = history.filter(item => item.id !== targetId);
    saveData(`${keyPrefix}_history`, JSON.stringify(newHistory));

    const list = document.getElementById(`hist-list-${keyPrefix}`);
    if (list) list.innerHTML = renderHistoryItems(keyPrefix);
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

                if (!walletMap[loc]) walletMap[loc] = 0;
                walletMap[loc] += lineVal;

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
    } else if (diff < 0) {
        document.body.classList.remove('market-up');
        document.body.classList.add('market-down');
        
        // 大下落 (Market Crash) Trigger: -7% or more
        if (percentage <= -7) {
            document.body.classList.add('market-crash');
        } else {
            document.body.classList.remove('market-crash');
        }
    } else {
        document.body.classList.remove('market-up', 'market-down', 'market-crash');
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

    const entries = Object.entries(walletMap).sort((a,b) => b[1] - a[1]);
    
    if (entries.length === 0) {
        container.innerHTML = `<div class="no-history-msg">No wallets found</div>`;
        return;
    }

    entries.forEach(([name, value]) => {
        const valStr = isBalanceHidden ? '****' : `¥${Math.floor(value).toLocaleString()}`;
        const isUnassigned = name === 'Unassigned';
        const unassignedMark = isUnassigned ? ' ⚠️' : '';
        
        html += `
            <div class="wallet-item" style="${isUnassigned ? 'border-color: rgba(244, 63, 94, 0.3);' : ''}">
                <div class="wallet-name" style="${isUnassigned ? 'color: var(--negative);' : ''}">👛 ${name}${unassignedMark}</div>
                <div class="wallet-value">${valStr}</div>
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
    
    if (data.length === 0) { 
        if (pieChartInstance) { pieChartInstance.destroy(); pieChartInstance = null; }
        noDataMsg.style.display = 'block'; 
        canvas.style.display = 'none'; 
        return; 
    } else { 
        noDataMsg.style.display = 'none'; 
        canvas.style.display = 'block'; 
    }
    
    // 完全に新しく作るのではなく、ある場合は差分更新して描画コストを落とす
    if (pieChartInstance) {
        pieChartInstance.data.labels = labels;
        pieChartInstance.data.datasets[0].data = data;
        pieChartInstance.data.datasets[0].backgroundColor = colors;
        pieChartInstance.update();
        return;
    }

    pieChartInstance = new Chart(ctx, {
        type: 'pie',
        data: {
            labels: labels,
            datasets: [{
                data: data, backgroundColor: colors, borderWidth: 2, borderColor: '#080512', hoverOffset: 6
            }]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: {
                legend: { position: 'bottom', labels: { color: '#a1a1aa', padding: 20, font: { family: 'Outfit', size: 12 } } },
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

function renderHistoryChart() {
    const ctxEl = document.getElementById('historyChart');
    if (!ctxEl) return;
    const ctx = ctxEl.getContext('2d');
    const noMsg = document.getElementById('noHistoryDataMessage');

    // 最新の現在値をチャートの末尾に追加して表示する（保存データとしてはpushしない）
    let renderData = [...assetHistory];
    
    // 履歴がない場合でも現在値があれば点としてプロットできる
    if (renderData.length === 0 && currentTotalJPY > 0) {
        const now = new Date();
        const timestamp = `${now.getFullYear()}/${String(now.getMonth()+1).padStart(2,'0')}/${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
        renderData.push({ timestamp, totalJPY: currentTotalJPY });
    } else if (renderData.length > 0 && currentTotalJPY !== renderData[renderData.length - 1].totalJPY) {
         // 最新データが前回と違う場合、または一番新しいポイントとして現在値を見せる
         const now = new Date();
         const timestamp = `${now.getFullYear()}/${String(now.getMonth()+1).padStart(2,'0')}/${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
         renderData.push({ timestamp, totalJPY: currentTotalJPY });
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
                        callback: function(val, index) { // 日付を省いて時刻だけ見せる
                            const ts = this.getLabelForValue(val);
                            return ts.split(' ')[1] || ts;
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
    const timestamp = `${now.getFullYear()}/${String(now.getMonth()+1).padStart(2,'0')}/${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
    const totalUSD = currentTotalJPY / currentUsdJpy;

    // Check last entry to prevent duplicate exact saves in short succession if unchanged
    if (assetHistory.length > 0) {
        const last = assetHistory[assetHistory.length - 1];
        if (last.totalJPY === currentTotalJPY && last.timestamp.split(' ')[1] === timestamp.split(' ')[1]) {
            return; // 描画直後と5分ごとの重複などを回避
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
