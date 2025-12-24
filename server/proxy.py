#!/usr/bin/env python3
import json
import os
import socket
import logging
from pathlib import Path
from typing import Optional
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from contextlib import suppress

# -------------------------- 日志配置 --------------------------
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
    handlers=[logging.StreamHandler()]
)
logger = logging.getLogger("qwen_api_server")

# -------------------------- 路径与全局配置 --------------------------
ROOT = Path(os.getcwd())
SERVER_DIR = ROOT / 'server'
DATA_DIR = ROOT / 'data'

# 确保核心目录存在
for dir_path in [SERVER_DIR, DATA_DIR]:
    dir_path.mkdir(exist_ok=True, parents=True)

ENV_PATH = SERVER_DIR / '.env'
PROMPT_PATH = SERVER_DIR / 'prompt.txt'

# 使用线程安全的方式存储API Key（替代裸全局变量）
class GlobalConfig:
    _api_key: str = os.environ.get('QWEN_API_KEY', '').strip()
    
    @classmethod
    def get_api_key(cls) -> str:
        return cls._api_key
    
    @classmethod
    def set_api_key(cls, key: str) -> None:
        cls._api_key = key.strip() if key else ''

# -------------------------- 模型定义 --------------------------
class ApiKeyPayload(BaseModel):
    apiKey: str

class QwenPayload(BaseModel):
    selected_points: Optional[list] = None
    scene_graph: Optional[dict] = None
    userText: Optional[str] = ''

# -------------------------- 核心工具函数 --------------------------
def parse_env(text: str) -> dict:
    """解析.env文件内容，增强容错性"""
    env = {}
    for line_num, line in enumerate(text.splitlines(), 1):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        if '=' not in line:
            logger.warning(f"无效的.env行（{line_num}）：缺少等号，跳过 -> {line}")
            continue
        k, v = line.split('=', 1)
        k = k.strip()
        v = v.strip()
        env[k] = v
    return env

def load_env() -> None:
    """加载.env文件中的API Key，增强异常处理"""
    try:
        if ENV_PATH.exists() and ENV_PATH.is_file():
            txt = ENV_PATH.read_text(encoding='utf-8')
            env = parse_env(txt)
            key = env.get('QWEN_API_KEY', '').strip()
            if key:
                GlobalConfig.set_api_key(key)
                logger.info("成功从.env文件加载API Key")
        else:
            logger.warning(f".env文件不存在：{ENV_PATH}")
    except Exception as e:
        logger.error(f"加载.env文件失败：{str(e)}", exc_info=True)

def save_env() -> None:
    """保存API Key到.env文件，增强容错性"""
    try:
        with ENV_PATH.open('w', encoding='utf-8') as f:
            f.write(f"QWEN_API_KEY={GlobalConfig.get_api_key() or ''}\n")
        logger.info("成功保存API Key到.env文件")
    except Exception as e:
        logger.error(f"保存.env文件失败：{str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"保存API Key失败：{str(e)}")

def load_system_prompt() -> str:
    """加载系统提示词，提供默认值并处理异常"""
    default_prompt = (
        '你是机器人任务规划助手。只返回JSON，不要任何解释性文本。'
        '严格输出 {"tasks":[{"name":"任务名","target":{"x":0,"y":0,"z":0}}]}。'
    )
    try:
        if PROMPT_PATH.exists() and PROMPT_PATH.is_file():
            prompt = PROMPT_PATH.read_text(encoding='utf-8').strip()
            return prompt if prompt else default_prompt
        else:
            logger.warning(f"提示词文件不存在，使用默认提示词：{PROMPT_PATH}")
            return default_prompt
    except Exception as e:
        logger.error(f"加载提示词文件失败：{str(e)}", exc_info=True)
        return default_prompt

# -------------------------- FastAPI 初始化 --------------------------
app = FastAPI(title="Qwen Robot Task API", version="1.0")

# CORS 中间件（保持原有配置）
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)

# -------------------------- API 接口 --------------------------
@app.put('/api/key', summary="设置/更新Qwen API Key")
def put_key(payload: ApiKeyPayload):
    key = (payload.apiKey or '').strip()
    if not key:
        raise HTTPException(status_code=400, detail='apiKey missing (不能为空)')
    
    # 更新全局配置
    GlobalConfig.set_api_key(key)
    
    # 保存到.env文件（忽略异常但记录日志）
    with suppress(Exception):
        save_env()
    
    logger.info("API Key已更新（请求来自客户端）")
    return {'ok': True}

@app.get('/api/scene_graph', summary="获取场景图数据")
def get_scene_graph():
    scene_graph_path = DATA_DIR / 'scene_graph(1).json'
    try:
        if not scene_graph_path.exists():
            raise FileNotFoundError(f"场景图文件不存在：{scene_graph_path}")
        
        with scene_graph_path.open('r', encoding='utf-8') as f:
            data = json.load(f)
        
        logger.info(f"成功读取场景图文件：{scene_graph_path}")
        return data
    
    except json.JSONDecodeError as e:
        logger.error(f"场景图文件JSON解析失败：{str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"场景图文件解析失败：{str(e)}")
    except Exception as e:
        logger.error(f"读取场景图文件失败：{str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"读取场景图失败：{str(e)}")

@app.post('/api/qwen', summary="调用通义千问流式接口生成任务规划")
def post_qwen(payload: QwenPayload):
    # 加载最新的API Key
    load_env()
    api_key = GlobalConfig.get_api_key()
    
    # 验证API Key
    if not api_key:
        logger.error("API Key未配置，拒绝请求")
        raise HTTPException(status_code=401, detail='apiKey not set on server')
    
    # 加载系统提示词
    system_prompt = load_system_prompt()
    
    # 构造用户请求内容（增强空值处理）
    user_content = json.dumps(
        {
            'prompt': payload.userText or '',
            'selected_points': payload.selected_points or [],
            'scene_graph': payload.scene_graph or None
        },
        ensure_ascii=False,
        skipkeys=True  # 跳过非字符串的key，避免JSON序列化失败
    )
    
    messages = [
        {'role': 'system', 'content': system_prompt},
        {'role': 'user', 'content': user_content}
    ]
    logger.info(f"构造千问请求完成，用户输入：{payload.userText[:50]}...")

    def generate():
        """流式响应生成器（增强异常处理和容错）"""
        req = Request(
            'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
            data=json.dumps({
                'model': 'qwen-plus',
                'messages': messages,
                'stream': True,
                'temperature': 0.1,  # 降低随机性，适配任务规划场景
                'max_tokens': 1024
            }, ensure_ascii=False).encode('utf-8'),
            headers={
                'Content-Type': 'application/json; charset=utf-8',
                'Authorization': f'Bearer {api_key}'
            },
            method='POST'
        )

        try:
            with urlopen(req, timeout=30) as resp:
                logger.info(f"千问API响应状态码：{resp.getcode()}")
                for line in resp:
                    line = line.decode('utf-8').strip()
                    if not line:
                        continue
                    
                    if line.startswith('data: '):
                        data_str = line[6:]
                        if data_str == '[DONE]':
                            logger.info("千问流式响应结束")
                            break
                        
                        try:
                            data = json.loads(data_str)
                            delta = (data.get('choices') or [{}])[0].get('delta', {}).get('content', '')
                            if delta:
                                yield delta
                        except json.JSONDecodeError as e:
                            logger.warning(f"解析千问响应行失败：{e} | 原始数据：{data_str}")
                            continue
                        except Exception as e:
                            logger.error(f"处理千问响应行异常：{e}", exc_info=True)
                            continue
        
        except socket.timeout:
            logger.error("千问API请求超时（30s）")
            yield " [Error: 请求超时，请稍后重试] "
        except HTTPError as e:
            err_msg = f"千问API返回错误：{e.code} - {e.reason}"
            logger.error(err_msg)
            yield f" [Error: {err_msg}] "
        except URLError as e:
            err_msg = f"网络连接失败：{e.reason}"
            logger.error(err_msg)
            yield f" [Error: {err_msg}] "
        except Exception as e:
            err_msg = f"未知错误：{str(e)}"
            logger.error(err_msg, exc_info=True)
            yield f" [Error: {err_msg}] "

    # 指定UTF-8编码，避免中文乱码
    return StreamingResponse(generate(), media_type='text/plain; charset=utf-8')

@app.get('/api/health', summary="健康检查接口")
def get_health():
    load_env()
    health_status = {
        'ok': True,
        'readiness': True,
        'hasKey': bool(GlobalConfig.get_api_key()),
        'serverDirExists': SERVER_DIR.exists(),
        'dataDirExists': DATA_DIR.exists(),
        'promptFileExists': PROMPT_PATH.exists()
    }
    logger.info(f"健康检查状态：{health_status}")
    return health_status

# -------------------------- 启动入口 --------------------------
if __name__ == '__main__':
    import uvicorn
    # 加载初始配置
    load_env()
    # 获取端口（默认3005）
    port = int(os.environ.get('PROXY_PORT', 3005))
    logger.info(f"启动Qwen API服务，端口：{port}，API Key已配置：{bool(GlobalConfig.get_api_key())}")
    # 启动服务（生产环境建议使用workers>1）
    uvicorn.run(
        app,
        host='0.0.0.0',
        port=port,
        log_level="info"
    )