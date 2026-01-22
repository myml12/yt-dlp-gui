import os
import json
import threading
from flask import Flask, render_template, request, jsonify, Response, stream_with_context
from flask_cors import CORS
import yt_dlp
from pathlib import Path
import queue
import time

app = Flask(__name__)
CORS(app)

# ダウンロード先ディレクトリ
DOWNLOAD_DIR = str(Path.home() / "Downloads")
os.makedirs(DOWNLOAD_DIR, exist_ok=True)

# 進捗情報を保存する辞書（セッションID -> キュー）
progress_queues = {}


def get_progress_queue(session_id):
    """セッションIDに対応する進捗キューを取得または作成"""
    if session_id not in progress_queues:
        progress_queues[session_id] = queue.Queue()
    return progress_queues[session_id]


def progress_hook(d, session_id):
    """yt-dlpの進捗フック"""
    progress_queue = get_progress_queue(session_id)

    if d['status'] == 'downloading':
        progress_queue.put({
            'status': 'downloading',
            'downloaded_bytes': d.get('downloaded_bytes', 0),
            'total_bytes': d.get('total_bytes'),
            'total_bytes_estimate': d.get('total_bytes_estimate'),
            'speed': d.get('speed'),
            'eta': d.get('eta'),
            'percent': d.get('_percent_str', 'N/A')
        })
    elif d['status'] == 'finished':
        progress_queue.put({
            'status': 'finished',
            'filename': d.get('filename', ''),
            'total_bytes': d.get('total_bytes', 0)
        })
    elif d['status'] == 'error':
        progress_queue.put({
            'status': 'error',
            'error': str(d.get('error', 'Unknown error'))
        })


@app.route('/')
def index():
    """メインページ"""
    return render_template('index.html')


@app.route('/api/download', methods=['POST'])
def download():
    """ダウンロード開始API"""
    data = request.json
    url = data.get('url')
    format_type = data.get('format_type', 'video')  # video, audio, both
    quality = data.get('quality', 'best')  # best, worst, 720p, 480p, etc.
    # mp4, mkv, webm, mp3, etc.
    output_format = data.get('output_format', 'mp4')
    selected_format_id = data.get('selected_format_id')  # 手動選択されたフォーマットID
    session_id = data.get('session_id', str(time.time()))

    if not url:
        return jsonify({'error': 'URL is required'}), 400

    # バックグラウンドでダウンロードを開始
    thread = threading.Thread(
        target=download_video,
        args=(url, format_type, quality, output_format,
              session_id, selected_format_id)
    )
    thread.daemon = True
    thread.start()

    return jsonify({
        'session_id': session_id,
        'status': 'started',
        'message': 'Download started'
    })


def download_video(url, format_type, quality, output_format, session_id, selected_format_id=None):
    """実際のダウンロード処理"""
    progress_queue = get_progress_queue(session_id)

    try:
        # 出力テンプレート
        output_template = os.path.join(DOWNLOAD_DIR, '%(title)s.%(ext)s')

        # オプション設定
        ydl_opts = {
            'outtmpl': output_template,
            'progress_hooks': [lambda d: progress_hook(d, session_id)],
            'quiet': True,
            'no_warnings': True,
        }

        # 手動でフォーマットIDが指定されている場合
        if selected_format_id:
            ydl_opts['format'] = selected_format_id
            # リマックス設定（出力形式が指定されている場合）
            if output_format in ['mp4', 'mkv', 'webm', 'avi', 'flv', 'mov']:
                ydl_opts['merge_output_format'] = output_format
        # 形式選択
        if format_type == 'audio':
            # 音声のみ
            ydl_opts['format'] = 'bestaudio/best'
            # 出力形式に応じてコーデックを設定
            audio_codec_map = {
                'mp3': 'mp3',
                'm4a': 'm4a',
                'opus': 'opus',
                'aac': 'aac',
                'wav': 'wav',
                'vorbis': 'vorbis',
                'flac': 'flac'
            }
            preferred_codec = audio_codec_map.get(output_format, 'mp3')
            ydl_opts['postprocessors'] = [{
                'key': 'FFmpegExtractAudio',
                'preferredcodec': preferred_codec,
            }]
        elif format_type == 'video':
            # 動画のみ（音声なし）
            if quality == 'best':
                ydl_opts['format'] = 'bestvideo/best'
            elif quality == 'worst':
                ydl_opts['format'] = 'worstvideo/worst'
            elif quality.endswith('p'):
                # 解像度指定（例: 720p, 1080p）
                # 指定解像度以下で最高品質を選択
                height = quality[:-1]
                # 指定解像度に最も近いものを優先
                ydl_opts['format'] = f'bestvideo[height<={height}]/best[height<={height}]/best'
                ydl_opts['format_sort'] = [
                    f'res:{height}', 'codec', 'br', 'fps']
            else:
                ydl_opts['format'] = 'bestvideo/best'

            # リマックス設定
            if output_format in ['mp4', 'mkv', 'webm', 'avi', 'flv', 'mov']:
                ydl_opts['merge_output_format'] = output_format
        else:  # both - 動画+音声（最高品質）
            # 品質に応じた形式選択
            if quality == 'best':
                # 動画を含む最高品質形式 + 最高音声 / 最高結合形式
                ydl_opts['format'] = 'bestvideo*+bestaudio/best'
            elif quality == 'worst':
                ydl_opts['format'] = 'worstvideo+worstaudio/worst'
            elif quality.endswith('p'):
                # 解像度指定：指定解像度以下で最高品質の動画+音声
                height = quality[:-1]
                # 指定解像度以下で最高品質の動画を選択し、最高音声と結合
                ydl_opts['format'] = f'bestvideo*[height<={height}]+bestaudio/best[height<={height}]/best'
                # 指定解像度に最も近いものを優先
                ydl_opts['format_sort'] = [
                    f'res:{height}', 'codec', 'br', 'fps']
            else:
                ydl_opts['format'] = 'bestvideo*+bestaudio/best'

            # フォーマットソート：解像度、コーデック、ビットレートを優先
            ydl_opts['format_sort'] = ['res', 'codec', 'br', 'fps']

            # リマックス設定
            if output_format in ['mp4', 'mkv', 'webm', 'avi', 'flv', 'mov']:
                ydl_opts['merge_output_format'] = output_format

        # プレイリスト設定
        if 'playlist' in url.lower() or 'list=' in url:
            ydl_opts['noplaylist'] = False
        else:
            ydl_opts['noplaylist'] = True

        # ダウンロード実行
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            ydl.download([url])

        progress_queue.put({
            'status': 'completed',
            'message': 'Download completed successfully'
        })

    except Exception as e:
        progress_queue.put({
            'status': 'error',
            'error': str(e)
        })


@app.route('/api/progress/<session_id>')
def get_progress(session_id):
    """進捗情報をストリーミング（SSE）"""
    def generate():
        progress_queue = get_progress_queue(session_id)

        # 初期メッセージ
        yield f"data: {json.dumps({'status': 'connected'})}\n\n"

        timeout_count = 0
        max_timeout = 300  # 5分間タイムアウト

        while timeout_count < max_timeout:
            try:
                # キューから進捗情報を取得（タイムアウト1秒）
                progress_data = progress_queue.get(timeout=1)
                yield f"data: {json.dumps(progress_data)}\n\n"
                timeout_count = 0

                # 完了またはエラー時は終了
                if progress_data.get('status') in ['completed', 'error', 'finished']:
                    break

            except queue.Empty:
                timeout_count += 1
                # ハートビート送信
                yield f"data: {json.dumps({'status': 'heartbeat'})}\n\n"

        # クリーンアップ
        if session_id in progress_queues:
            del progress_queues[session_id]

    return Response(
        stream_with_context(generate()),
        mimetype='text/event-stream',
        headers={
            'Cache-Control': 'no-cache',
            'X-Accel-Buffering': 'no'
        }
    )


@app.route('/api/info', methods=['POST'])
def get_info():
    """動画情報を取得（プレビュー用）"""
    data = request.json
    url = data.get('url')

    if not url:
        return jsonify({'error': 'URL is required'}), 400

    try:
        ydl_opts = {
            'quiet': True,
            'no_warnings': True,
        }

        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=False)
            info_dict = ydl.sanitize_info(info)

            # フォーマットリストを整理
            formats_list = []
            if 'formats' in info_dict:
                for fmt in info_dict['formats']:
                    format_info = {
                        'format_id': fmt.get('format_id', ''),
                        'ext': fmt.get('ext', ''),
                        'resolution': fmt.get('resolution', ''),
                        'width': fmt.get('width'),
                        'height': fmt.get('height'),
                        'fps': fmt.get('fps'),
                        'vcodec': fmt.get('vcodec', 'none'),
                        'acodec': fmt.get('acodec', 'none'),
                        'filesize': fmt.get('filesize'),
                        'filesize_approx': fmt.get('filesize_approx'),
                        'tbr': fmt.get('tbr'),
                        'vbr': fmt.get('vbr'),
                        'abr': fmt.get('abr'),
                        'format_note': fmt.get('format_note', ''),
                        'url': fmt.get('url', ''),
                    }
                    formats_list.append(format_info)

            return jsonify({
                'title': info_dict.get('title', 'N/A'),
                'duration': info_dict.get('duration', 0),
                'uploader': info_dict.get('uploader', 'N/A'),
                'view_count': info_dict.get('view_count', 0),
                'thumbnail': info_dict.get('thumbnail', ''),
                'formats_count': len(formats_list),
                'formats': formats_list,
                'is_playlist': 'entries' in info_dict
            })
    except Exception as e:
        return jsonify({'error': str(e)}), 500


if __name__ == '__main__':
    import sys
    # ポート番号を環境変数またはコマンドライン引数から取得
    port = int(os.environ.get('PORT', 5001))
    if len(sys.argv) > 1:
        try:
            port = int(sys.argv[1])
        except ValueError:
            print(
                f"Invalid port number: {sys.argv[1]}. Using default port 5001.")

    print(f"Starting server on http://localhost:{port}")
    app.run(debug=True, host='0.0.0.0', port=port)
