"""Download and validate the model assets used by MuseTalk 1.5."""
import hashlib
import json
import os
import shutil
import sys
import urllib.request
from pathlib import Path

SOURCES = [
 ('TMElyralab/MuseTalk', 'b32b9e5e6dcb70f4c9206ca35d094a6e9eec5975', 'models', ['musetalkV15/musetalk.json', 'musetalkV15/unet.pth']),
 ('stabilityai/sd-vae-ft-mse', '31f26fdeee1355a5c34592e401dd41e45d25a493', 'models/sd-vae', ['config.json', 'diffusion_pytorch_model.bin']),
 ('openai/whisper-tiny', '169d4a4341b33bc18d8881c4b69c2e104e1cc0af', 'models/whisper', ['config.json', 'pytorch_model.bin', 'preprocessor_config.json']),
 ('yzd-v/DWPose', '1a7144101628d69ee7a3768d1ee3a094070dc388', 'models/dwpose', ['dw-ll_ucoco_384.pth']),
 ('camenduru/MuseTalk', '5cfe77e50e1dc10ac599e5340d610d69a5086af2', 'models', ['face-parse-bisent/79999_iter.pth', 'face-parse-bisent/resnet18-5c106cde.pth']),
]
HASHES = {
 'models/musetalkV15/unet.pth':'7ebf6c98c181e20838e4c0054e96e944ac60d5d692cc01db42839fe11b787007',
 'models/dwpose/dw-ll_ucoco_384.pth':'0d9408b13cd863c4e95a149dd31232f88f2a12aa6cf8964ed74d7d97748c7a07',
 'models/face-parse-bisent/79999_iter.pth':'468e13ca13a9b43cc0881a9f99083a430e9c0a38abd935431d1c28ee94b26567',
 'models/face-parse-bisent/resnet18-5c106cde.pth':'5c106cde386e87d4033832f2996f5493238eda96ccf559d1d62760c4de0613f8',
 'models/sd-vae/diffusion_pytorch_model.bin':'1b4889b6b1d4ce7ae320a02dedaeff1780ad77d415ea0d744b476155c6377ddc',
 'models/whisper/pytorch_model.bin':'9607f98a2b22d9e229ae43c52ecea79dcede9e0c5cfae67e8da6eda86d8aac1d',
 'torch-cache/hub/checkpoints/s3fd-619a316812.pth':'619a31681264d3f7f7fc7a16a42cbbe8b23f31a256f75a366e5a1bcd59b33543',
}

def sha(path):
 h=hashlib.sha256()
 with path.open('rb') as f:
  for chunk in iter(lambda:f.read(1024*1024),b''): h.update(chunk)
 return h.hexdigest()

def main(root):
 from huggingface_hub import snapshot_download
 for repo,revision,target,files in SOURCES:
  print('Downloading',repo,flush=True)
  snapshot=Path(snapshot_download(repo,revision=revision,allow_patterns=files))
  for file in files:
   dst=root/target/file;dst.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(snapshot/file,dst)
 detector=root/'torch-cache/hub/checkpoints/s3fd-619a316812.pth';detector.parent.mkdir(parents=True,exist_ok=True)
 with urllib.request.urlopen('https://www.adrianbulat.com/downloads/python-fan/s3fd-619a316812.pth',timeout=120) as source, detector.open('wb') as target: shutil.copyfileobj(source,target)
 for file,expected in HASHES.items():
  if sha(root/file) != expected: raise ValueError(f'Checkpoint checksum failed: {file}')
 import torch,cv2,mmcv,mmpose
 (root/'musetalk').symlink_to(root/'repo/musetalk', target_is_directory=True)
 os.chdir(root)
 os.environ['TORCH_HOME']=str(root/'torch-cache')
 sys.path.insert(0,str(root/'repo'))
 sys.path.insert(0,str(root/'repo/musetalk/utils'))
 import scripts.inference
 from transformers import WhisperModel
 from diffusers import AutoencoderKL
 if not torch.cuda.is_available(): raise ValueError('MuseTalk needs an NVIDIA CUDA GPU.')
 print(json.dumps({'ready':True,'modelReady':True}),flush=True)

if __name__=='__main__':main(Path(sys.argv[1]))
