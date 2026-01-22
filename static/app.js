let currentSessionId = null;
let eventSource = null;

// DOM要素の取得
const form = document.getElementById('downloadForm');
const urlInput = document.getElementById('url');
const formatTypeSelect = document.getElementById('formatType');
const qualitySelect = document.getElementById('quality');
const outputFormatSelect = document.getElementById('outputFormat');
const downloadBtn = document.getElementById('downloadBtn');
const infoBtn = document.getElementById('infoBtn');
const videoInfo = document.getElementById('videoInfo');
const progressCard = document.getElementById('progressCard');
const progressFill = document.getElementById('progressFill');
const progressText = document.getElementById('progressText');
const progressSpeed = document.getElementById('progressSpeed');
const progressDetails = document.getElementById('progressDetails');
const messageArea = document.getElementById('messageArea');
const clearBtn = document.getElementById('clearBtn');
const formatSelection = document.getElementById('formatSelection');
const formatList = document.getElementById('formatList');
const useManualFormat = document.getElementById('useManualFormat');
const autoSelectionOptions = document.getElementById('autoSelectionOptions');
let selectedFormatId = null;
let formatsData = [];

// URL入力欄でEnterキーを押したときに情報取得
urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        infoBtn.click();
    }
});

// フォーム送信
form.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const url = urlInput.value.trim();
    if (!url) {
        showMessage('URLを入力してください', 'error');
        return;
    }

    const formatType = formatTypeSelect.value;
    const quality = qualitySelect.value;
    const outputFormat = outputFormatSelect.value;
    const useManual = useManualFormat.checked;
    const manualFormatId = useManual ? selectedFormatId : null;

    // 手動選択モードでフォーマットが選択されていない場合
    if (useManual && !manualFormatId) {
        showMessage('フォーマットを選択してください', 'error');
        return;
    }

    // 音声のみの場合は品質選択を無視
    if (formatType === 'audio' && !useManual) {
        // 出力形式を音声形式に制限
        if (!['mp3', 'm4a', 'opus', 'aac', 'wav'].includes(outputFormat)) {
            showMessage('音声のみの場合は音声形式を選択してください', 'error');
            return;
        }
    }

    // ボタンを無効化
    downloadBtn.disabled = true;
    downloadBtn.querySelector('#btnText').textContent = 'ダウンロード中...';

    // セッションIDを生成
    currentSessionId = Date.now().toString();

    try {
        const response = await fetch('/api/download', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                url: url,
                format_type: formatType,
                quality: quality,
                output_format: outputFormat,
                selected_format_id: manualFormatId,
                session_id: currentSessionId
            })
        });

        const data = await response.json();

        if (response.ok) {
            progressCard.style.display = 'block';
            progressCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            
            // 進捗監視を開始
            startProgressMonitoring(currentSessionId);
        } else {
            showMessage(data.error || 'ダウンロードの開始に失敗しました', 'error');
            downloadBtn.disabled = false;
            downloadBtn.querySelector('#btnText').textContent = 'ダウンロード開始';
        }
    } catch (error) {
        showMessage('エラーが発生しました: ' + error.message, 'error');
        downloadBtn.disabled = false;
        downloadBtn.querySelector('#btnText').textContent = 'ダウンロード開始';
    }
});

// 動画情報取得
infoBtn.addEventListener('click', async () => {
    const url = urlInput.value.trim();
    if (!url) {
        showMessage('URLを入力してください', 'error');
        return;
    }

    infoBtn.disabled = true;
    infoBtn.textContent = '取得中...';

    try {
        const response = await fetch('/api/info', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ url: url })
        });

        const data = await response.json();

        if (response.ok) {
            displayVideoInfo(data);
            videoInfo.style.display = 'block';
            
            // フォーマットリストを表示
            if (data.formats && data.formats.length > 0) {
                formatsData = data.formats;
                displayFormatList(data.formats);
                formatSelection.style.display = 'block';
                // デフォルトで手動選択モードがONなので、フォーマットリストを表示
                if (useManualFormat.checked) {
                    formatList.style.display = 'block';
                    autoSelectionOptions.style.display = 'none';
                } else {
                    formatList.style.display = 'none';
                    autoSelectionOptions.style.display = 'grid';
                }
            }
        } else {
            showMessage(data.error || '情報の取得に失敗しました', 'error');
        }
    } catch (error) {
        showMessage('エラーが発生しました: ' + error.message, 'error');
    } finally {
        infoBtn.disabled = false;
        infoBtn.textContent = '情報取得';
    }
});

// 動画情報を表示
function displayVideoInfo(info) {
    const titleEl = document.getElementById('infoTitle');
    const detailsEl = document.getElementById('infoDetails');
    const thumbnailEl = document.getElementById('thumbnail');

    titleEl.textContent = info.title || 'タイトル不明';
    
    const duration = formatDuration(info.duration);
    const viewCount = info.view_count ? formatNumber(info.view_count) : '不明';
    const playlistText = info.is_playlist ? ' (プレイリスト)' : '';
    
    detailsEl.innerHTML = `
        <strong>アップローダー:</strong> ${info.uploader || '不明'}<br>
        <strong>再生時間:</strong> ${duration}<br>
        <strong>再生回数:</strong> ${viewCount}回${playlistText}
    `;

    if (info.thumbnail) {
        thumbnailEl.src = info.thumbnail;
        thumbnailEl.style.display = 'block';
    } else {
        thumbnailEl.style.display = 'none';
    }
}

// フォーマットリストを表示
function displayFormatList(formats) {
    formatList.innerHTML = '';
    
    formats.forEach((fmt, index) => {
        const formatItem = document.createElement('div');
        formatItem.className = 'format-item';
        formatItem.dataset.formatId = fmt.format_id;
        
        const resolution = fmt.resolution || (fmt.width && fmt.height ? `${fmt.width}x${fmt.height}` : '不明');
        const fps = fmt.fps ? `${fmt.fps}fps` : '';
        const vcodec = fmt.vcodec && fmt.vcodec !== 'none' ? fmt.vcodec.split('.')[0] : '';
        const acodec = fmt.acodec && fmt.acodec !== 'none' ? fmt.acodec.split('.')[0] : '';
        const codecs = [vcodec, acodec].filter(c => c).join(' + ') || '不明';
        
        const filesize = fmt.filesize || fmt.filesize_approx;
        const sizeText = filesize ? formatFileSize(filesize) : '不明';
        
        const tbr = fmt.tbr ? `${Math.round(fmt.tbr)}kbps` : '';
        const bitrate = [fmt.vbr ? `V:${Math.round(fmt.vbr)}k` : '', fmt.abr ? `A:${Math.round(fmt.abr)}k` : ''].filter(b => b).join(' ') || tbr || '';
        
        formatItem.innerHTML = `
            <input type="radio" name="formatSelect" id="format_${index}" value="${fmt.format_id}">
            <label for="format_${index}" class="format-info" style="flex: 1; cursor: pointer;">
                <span class="format-id">ID: ${fmt.format_id} (${fmt.ext || '不明'})</span>
                <span class="format-details">
                    ${resolution ? `<span>解像度: ${resolution}</span>` : ''}
                    ${fps ? `<span>${fps}</span>` : ''}
                    ${codecs ? `<span>コーデック: ${codecs}</span>` : ''}
                    ${bitrate ? `<span>ビットレート: ${bitrate}</span>` : ''}
                    ${fmt.format_note ? `<span>${fmt.format_note}</span>` : ''}
                </span>
            </label>
            <span class="format-size">${sizeText}</span>
        `;
        
        formatItem.addEventListener('click', (e) => {
            if (e.target.type !== 'radio') {
                const radio = formatItem.querySelector('input[type="radio"]');
                radio.checked = true;
                selectedFormatId = fmt.format_id;
                updateFormatSelection();
            } else {
                selectedFormatId = fmt.format_id;
                updateFormatSelection();
            }
        });
        
        formatList.appendChild(formatItem);
    });
}

// フォーマット選択の更新
function updateFormatSelection() {
    document.querySelectorAll('.format-item').forEach(item => {
        const radio = item.querySelector('input[type="radio"]');
        if (radio.checked) {
            item.classList.add('selected');
        } else {
            item.classList.remove('selected');
        }
    });
}

// ファイルサイズをフォーマット
function formatFileSize(bytes) {
    if (!bytes) return '不明';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(2) + ' KB';
    if (bytes < 1024 * 1024 * 1024) return (bytes / 1024 / 1024).toFixed(2) + ' MB';
    return (bytes / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}

// 進捗監視を開始
function startProgressMonitoring(sessionId) {
    // 既存の接続を閉じる
    if (eventSource) {
        eventSource.close();
    }

    // 進捗表示をリセット
    progressFill.style.width = '0%';
    progressText.textContent = '準備中...';
    progressSpeed.textContent = '';
    progressDetails.textContent = '';

    // EventSourceで進捗を監視
    eventSource = new EventSource(`/api/progress/${sessionId}`);

    eventSource.onmessage = (event) => {
        try {
            const data = JSON.parse(event.data);

            if (data.status === 'downloading') {
                updateProgress(data);
            } else if (data.status === 'finished') {
                progressFill.style.width = '100%';
                progressText.textContent = 'ダウンロード完了';
                progressSpeed.textContent = '';
                progressDetails.textContent = `ファイル: ${data.filename || '完了'}`;
            } else if (data.status === 'completed') {
                progressFill.style.width = '100%';
                progressText.textContent = '完了';
                progressSpeed.textContent = '';
                progressDetails.textContent = data.message || 'ダウンロードが完了しました';
                showMessage('ダウンロードが完了しました！', 'success');
                
                // ボタンを有効化
                downloadBtn.disabled = false;
                downloadBtn.querySelector('#btnText').textContent = 'ダウンロード開始';
                
                // クリアボタンを表示
                clearBtn.style.display = 'block';
                
                // 接続を閉じる
                eventSource.close();
            } else if (data.status === 'error') {
                progressText.textContent = 'エラー';
                progressDetails.textContent = data.error || 'エラーが発生しました';
                showMessage('エラー: ' + (data.error || '不明なエラー'), 'error');
                
                // ボタンを有効化
                downloadBtn.disabled = false;
                downloadBtn.querySelector('#btnText').textContent = 'ダウンロード開始';
                
                // クリアボタンを表示
                clearBtn.style.display = 'block';
                
                // 接続を閉じる
                eventSource.close();
            }
        } catch (error) {
            console.error('進捗データの解析エラー:', error);
        }
    };

    eventSource.onerror = (error) => {
        console.error('EventSource error:', error);
        // エラー時は接続を閉じる
        if (eventSource) {
            eventSource.close();
        }
    };
}

// 進捗を更新
function updateProgress(data) {
    const total = data.total_bytes || data.total_bytes_estimate || 0;
    const downloaded = data.downloaded_bytes || 0;
    
    let percent = 0;
    if (total > 0) {
        percent = (downloaded / total) * 100;
    } else if (data.percent && data.percent !== 'N/A') {
        percent = parseFloat(data.percent.replace('%', ''));
    }

    progressFill.style.width = `${Math.min(percent, 100)}%`;
    
    const downloadedMB = (downloaded / 1024 / 1024).toFixed(2);
    const totalMB = total > 0 ? (total / 1024 / 1024).toFixed(2) : '?';
    const speed = data.speed ? formatSpeed(data.speed) : '';
    const eta = data.eta ? formatTime(data.eta) : '';

    progressText.textContent = `${downloadedMB} MB / ${totalMB} MB (${percent.toFixed(1)}%)`;
    progressSpeed.textContent = speed ? `${speed} - 残り時間: ${eta}` : '';
}

// メッセージを表示
function showMessage(message, type = 'info') {
    const messageEl = document.createElement('div');
    messageEl.className = `message ${type}`;
    messageEl.textContent = message;
    
    messageArea.appendChild(messageEl);
    
    // 5秒後に自動削除（エラーは10秒）
    setTimeout(() => {
        messageEl.remove();
    }, type === 'error' ? 10000 : 5000);
}

// 時間をフォーマット
function formatDuration(seconds) {
    if (!seconds) return '不明';
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    
    if (hours > 0) {
        return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${minutes}:${secs.toString().padStart(2, '0')}`;
}

// 数値をフォーマット
function formatNumber(num) {
    if (num >= 1000000000) {
        return (num / 1000000000).toFixed(1) + 'B';
    } else if (num >= 1000000) {
        return (num / 1000000).toFixed(1) + 'M';
    } else if (num >= 1000) {
        return (num / 1000).toFixed(1) + 'K';
    }
    return num.toString();
}

// 速度をフォーマット
function formatSpeed(bytesPerSecond) {
    if (bytesPerSecond >= 1024 * 1024) {
        return (bytesPerSecond / 1024 / 1024).toFixed(2) + ' MB/s';
    } else if (bytesPerSecond >= 1024) {
        return (bytesPerSecond / 1024).toFixed(2) + ' KB/s';
    }
    return bytesPerSecond.toFixed(2) + ' B/s';
}

// 時間をフォーマット
function formatTime(seconds) {
    if (seconds < 60) {
        return `${seconds}秒`;
    } else if (seconds < 3600) {
        const minutes = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${minutes}分${secs}秒`;
    } else {
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        return `${hours}時間${minutes}分`;
    }
}

// 手動選択モードの切り替え
useManualFormat.addEventListener('change', () => {
    const isManual = useManualFormat.checked;
    
    if (isManual) {
        // 手動選択モード: フォーマットリストを表示、自動選択オプションを非表示
        formatList.style.display = 'block';
        autoSelectionOptions.style.display = 'none';
    } else {
        // 自動選択モード: フォーマットリストを非表示、自動選択オプションを表示
        formatList.style.display = 'none';
        autoSelectionOptions.style.display = 'grid';
        selectedFormatId = null;
        document.querySelectorAll('.format-item').forEach(item => {
            item.classList.remove('selected');
            const radio = item.querySelector('input[type="radio"]');
            if (radio) radio.checked = false;
        });
    }
});

// 形式選択に応じて出力形式を調整
formatTypeSelect.addEventListener('change', () => {
    const formatType = formatTypeSelect.value;
    const outputFormat = outputFormatSelect;
    
    if (formatType === 'audio') {
        // 音声形式のみ表示
        outputFormat.innerHTML = `
            <option value="mp3">MP3</option>
            <option value="m4a">M4A</option>
            <option value="opus">Opus</option>
            <option value="aac">AAC</option>
            <option value="wav">WAV</option>
        `;
    } else {
        // 動画形式を表示（動画のみ、動画+音声）
        outputFormat.innerHTML = `
            <option value="mp4">MP4</option>
            <option value="mkv">MKV</option>
            <option value="webm">WebM</option>
        `;
    }
});

// クリアボタンの処理
clearBtn.addEventListener('click', () => {
    clearForm();
});

// フォームをクリア
function clearForm() {
    // フォームをリセット
    form.reset();
    
    // URL入力をクリア
    urlInput.value = '';
    
    // 動画情報を非表示
    videoInfo.style.display = 'none';
    
    // フォーマット選択を非表示
    formatSelection.style.display = 'none';
    useManualFormat.checked = false;
    selectedFormatId = null;
    formatsData = [];
    
    // 自動選択オプションを表示
    autoSelectionOptions.style.display = 'grid';
    
    // 進捗カードを非表示
    progressCard.style.display = 'none';
    clearBtn.style.display = 'none';
    
    // 進捗表示をリセット
    progressFill.style.width = '0%';
    progressText.textContent = '準備中...';
    progressSpeed.textContent = '';
    progressDetails.textContent = '';
    
    // メッセージエリアをクリア
    messageArea.innerHTML = '';
    
    // セッションIDをリセット
    currentSessionId = null;
    
    // EventSourceを閉じる
    if (eventSource) {
        eventSource.close();
        eventSource = null;
    }
    
    // 形式に応じた出力形式を再設定
    const formatType = formatTypeSelect.value;
    if (formatType === 'audio') {
        outputFormatSelect.innerHTML = `
            <option value="mp3">MP3</option>
            <option value="m4a">M4A</option>
            <option value="opus">Opus</option>
            <option value="aac">AAC</option>
            <option value="wav">WAV</option>
        `;
    } else {
        outputFormatSelect.innerHTML = `
            <option value="mp4">MP4</option>
            <option value="mkv">MKV</option>
            <option value="webm">WebM</option>
        `;
    }
}

// 初期化時に形式に応じた出力形式を設定
document.addEventListener('DOMContentLoaded', () => {
    const formatType = formatTypeSelect.value;
    if (formatType !== 'audio') {
        // 動画形式をデフォルトに設定
        outputFormatSelect.innerHTML = `
            <option value="mp4">MP4</option>
            <option value="mkv">MKV</option>
            <option value="webm">WebM</option>
        `;
    }
    
    // デフォルトで手動選択モードがONなので、自動選択オプションを非表示
    if (useManualFormat.checked) {
        autoSelectionOptions.style.display = 'none';
    }
});

