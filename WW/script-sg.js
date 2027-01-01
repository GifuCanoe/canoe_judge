document.addEventListener('DOMContentLoaded', () => {
    const rawSection = (document.body.dataset.section || 'START').toUpperCase();
    const isGoal = rawSection === 'GOAL';

    const SECTION_CONFIG = isGoal
        ? {
            section: 'GOAL',
            backupKey: 'canoe_goal_backup',
            triggerKey: 'G',
            mainBtnId: 'finish-btn',
            mainType: 'FINISH',
            subBtnId: 'dnf-btn',
            subType: 'DNF',
            headerLabel: 'Goal Time',
            restoreMsg: (round) => `前回の「${round}」の未送信データが残っています。復元しますか？`,
            editPrompt: (bib) =>
                `【Bib ${bib}】のゴール時刻を手動入力・修正してください\n(例: 12:34:56.78、または DNS / DNF / 空欄にしてOK)`
        }
        : {
            section: 'START',
            backupKey: 'canoe_start_backup',
            triggerKey: 'S',
            mainBtnId: 'start-btn',
            mainType: 'START',
            subBtnId: 'dns-btn',
            subType: 'DNS',
            headerLabel: 'Start Time',
            restoreMsg: (round) => `前回の「${round}」の未送信データが残っています。復元しますか？\n（キャンセルすると新しい名簿を取得できます）`,
            editPrompt: (bib) =>
                `【Bib ${bib}】のスタート時刻を手動入力・修正してください\n(例: 12:34:56.78、または DNS / 空欄にしてOK)`
        };

    let allData = [];
    let currentInputArrayIndex = 0;
    let currentRound = "";
    let lastRecordTime = 0;
    const CHATTERING_DELAY = 500;   // チャタリング防止時間（ミリ秒）

    const arraysContainer = document.getElementById('arrays-container');
    const roundBtns = document.querySelectorAll('.round-toggle-btn');
    const loadingMessage = document.getElementById('loading-message');

    // --- 音声設定 ---
    const soundMain = new Audio('sound_0.mp3');
    const soundSub = new Audio('sound_2.mp3');
    let isAudioUnlocked = false;

    const unlockAudio = () => {
        if (isAudioUnlocked) return;
        Promise.all([soundMain.play(), soundSub.play()]).then(() => {
            soundMain.pause(); soundMain.currentTime = 0;
            soundSub.pause();  soundSub.currentTime = 0;
            isAudioUnlocked = true;
            console.log("Audio Unlocked");
        }).catch(() => console.log("Audio waiting..."));
        document.removeEventListener('click', unlockAudio);
        document.removeEventListener('touchstart', unlockAudio);
    };
    document.addEventListener('click', unlockAudio);
    document.addEventListener('touchstart', unlockAudio);

    // --- バックアップ機能 ---
    function saveBackup() {
        const backup = {
            round: currentRound,
            data: allData,
            index: currentInputArrayIndex
        };
        localStorage.setItem(SECTION_CONFIG.backupKey, JSON.stringify(backup));
    }

    function checkBackup() {
        const saved = localStorage.getItem(SECTION_CONFIG.backupKey);
        if (!saved) return;
        try {
            const backup = JSON.parse(saved);
            if (confirm(SECTION_CONFIG.restoreMsg(backup.round))) {
                allData = backup.data;
                currentRound = backup.round;
                currentInputArrayIndex = backup.index;
                render();
                document.getElementById('file-setup').style.display = 'none';
            } else {
                localStorage.removeItem(SECTION_CONFIG.backupKey);
            }
        } catch (e) {
            console.error("Backup parse error", e);
        }
    }

    function getTimestamp() {
        const now = new Date();
        const h = String(now.getHours()).padStart(2, '0');
        const m = String(now.getMinutes()).padStart(2, '0');
        const s = String(now.getSeconds()).padStart(2, '0');
        const ms = String(Math.floor(now.getMilliseconds() / 10)).padStart(2, '0');
        return `${h}:${m}:${s}.${ms}`;
    }

    function findNextEmpty() {
        let foundNext = false;
        for (let i = currentInputArrayIndex + 1; i < allData.length; i++) {
            if (!allData[i][2]) {
                currentInputArrayIndex = i;
                foundNext = true;
                break;
            }
        }
        if (!foundNext) {
            for (let i = 0; i < currentInputArrayIndex; i++) {
                if (!allData[i][2]) {
                    currentInputArrayIndex = i;
                    foundNext = true;
                    break;
                }
            }
        }
    }

    // 名簿取得
    async function fetchRoster(roundName) {
        localStorage.removeItem(SECTION_CONFIG.backupKey);
        currentRound = roundName;
        loadingMessage.textContent = `${roundName}の名簿を取得中...`;
        try {
            const res = await fetch(`${APP_CONFIG.GAS_URL}?round=${encodeURIComponent(roundName)}`);
            const list = await res.json();

            if (isGoal) {
                allData = list.map(item => {
                    const initialStatus = (item[2] === "DNS") ? "DNS" : null;
                    return [item[0], item[1], initialStatus];
                });
                currentInputArrayIndex = 0;
                if (allData.length > 0 && allData[currentInputArrayIndex][2] === "DNS") {
                    findNextEmpty();
                }
            } else {
                allData = list.map(item => [item[0], item[1], null]);
                currentInputArrayIndex = 0;
            }

            render();
            document.getElementById('file-setup').style.display = 'none';
            saveBackup();
        } catch (e) {
            loadingMessage.innerHTML = `<span style="color:red;">取得失敗</span>`;
        }
    }

    // 記録処理
    function recordTime(type) {
        if (allData.length === 0) return;

        if (isGoal && type !== 'CLEAR' && allData[currentInputArrayIndex][2] === 'DNS') {
            console.log("DNS選手のためスキップします");
            findNextEmpty();
            render();
            return;
        }

        const now = Date.now();
        if (type !== 'CLEAR') {
            if (now - lastRecordTime < CHATTERING_DELAY) {
                console.log("Chattering prevented");
                return;
            }
            lastRecordTime = now;
        }

        if (type === SECTION_CONFIG.mainType) {
            allData[currentInputArrayIndex][2] = getTimestamp();
            soundMain.currentTime = 0;
            soundMain.play().catch(e => console.error("Sound error:", e));
        } else if (type === SECTION_CONFIG.subType) {
            allData[currentInputArrayIndex][2] = SECTION_CONFIG.subType;
            soundSub.currentTime = 0;
            soundSub.play().catch(e => console.error("Sound error:", e));
        } else if (type === 'CLEAR') {
            allData[currentInputArrayIndex][2] = null;
        }

        if (type !== 'CLEAR') {
            findNextEmpty();
        }

        render();
        saveBackup();
        sync();
    }

    async function sync() {
        try {
            await fetch(APP_CONFIG.GAS_URL, {
                method: "POST",
                mode: "no-cors",
                body: JSON.stringify({
                    section: SECTION_CONFIG.section,
                    round: currentRound,
                    data: allData
                })
            });
        } catch (e) { console.error("Sync Error"); }
    }

    function render() {
        arraysContainer.innerHTML = '';
        allData.forEach((rowValues, i) => {
            const row = document.createElement('div');
            row.className = `array-row ${i === currentInputArrayIndex ? 'active-row' : ''}`;
            row.id = `row-${i}`;
            row.onclick = () => {
                currentInputArrayIndex = i;
                render();
                saveBackup();
            };

            rowValues.forEach((val, j) => {
                const cell = document.createElement('div');
                const cellType = j === 0 ? 'cat-cell' : (j === 1 ? 'bib-cell' : 'time-cell');
                cell.className = `cell ${cellType}`;

                if (j === 0 && val) {
                    const cat = String(val).toUpperCase();
                    if (cat.includes('MK1')) cell.classList.add('cat-mk1');
                    else if (cat.includes('WK1')) cell.classList.add('cat-wk1');
                    else if (cat.includes('DR-M')) cell.classList.add('cat-drm');
                    else if (cat.includes('DR-W')) cell.classList.add('cat-drw');
                }

                if (isGoal && j === 2 && val === 'DNS') {
                    cell.style.backgroundColor = '#666';
                    cell.style.color = '#ccc';
                }

                cell.textContent = val || '';
                row.appendChild(cell);
            });

            const editCell = document.createElement('div');
            editCell.className = 'cell edit-btn-cell';

            const editBtn = document.createElement('button');
            editBtn.className = 'row-edit-btn';
            editBtn.textContent = '✎';
            editBtn.title = 'この行の時刻を手動入力・修正';
            editBtn.onclick = (e) => {
                e.stopPropagation();
                currentInputArrayIndex = i;
                const currentVal = rowValues[2] || '';
                const input = prompt(SECTION_CONFIG.editPrompt(rowValues[1]), currentVal);
                if (input !== null) {
                    const trimmed = input.trim();
                    allData[i][2] = trimmed === '' ? null : trimmed;
                    render();
                    saveBackup();
                    sync();
                }
            };

            editCell.appendChild(editBtn);
            row.appendChild(editCell);
            arraysContainer.appendChild(row);
        });

        const activeRow = document.getElementById(`row-${currentInputArrayIndex}`);
        if (activeRow) {
            activeRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }

    checkBackup();

    roundBtns.forEach(btn => btn.onclick = () => fetchRoster(btn.dataset.round));
    document.getElementById(SECTION_CONFIG.mainBtnId).onclick = () => recordTime(SECTION_CONFIG.mainType);
    document.getElementById(SECTION_CONFIG.subBtnId).onclick = () => recordTime(SECTION_CONFIG.subType);
    document.getElementById('clear-btn').onclick = () => recordTime('CLEAR');

    document.getElementById('column-headers').innerHTML = `
        <div class="header-row">
            <div class="header-cell cat-cell">Category</div>
            <div class="header-cell bib-cell">Bib</div>
            <div class="header-cell time-cell">${SECTION_CONFIG.headerLabel}</div>
            <div class="header-cell edit-btn-cell" style="background:transparent !important; border:none; width: 50px; flex-shrink: 0;"></div>
        </div>`;

    document.addEventListener('keydown', (event) => {
        if (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA') return;
        const key = event.key.toUpperCase();
        if (key === SECTION_CONFIG.triggerKey) recordTime(SECTION_CONFIG.mainType);
        else if (key === 'D') recordTime(SECTION_CONFIG.subType);
        else if (key === 'C') recordTime('CLEAR');
    });
});