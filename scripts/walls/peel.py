# 1. Where old paint has come off, from a scanned board.
import numpy as np, os
from PIL import Image
S=os.environ.get('WALLS_WORK','walls-work')+'/src/'
im=np.asarray(Image.open(S+'wood_peeling_paint_weathered_Diffuse.jpg').convert('RGB')).astype(np.float32)/255
d=im[...,0]-im[...,2]
print(np.percentile(d,[1,10,50,90,99]))
m=np.clip((d-np.percentile(d,40))/(np.percentile(d,97)-np.percentile(d,40)),0,1)
Image.fromarray((m*255).astype(np.uint8)).save(S+'peel.png')
