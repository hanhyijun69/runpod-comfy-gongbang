import json, sys, time, urllib.request, os
C="http://127.0.0.1:28211"
OUT="/workspace/cmp_out"; os.makedirs(OUT,exist_ok=True)
def post(p,d):
    r=urllib.request.Request(C+p,json.dumps(d).encode(),{"Content-Type":"application/json"})
    return json.load(urllib.request.urlopen(r))
def get(p): return json.load(urllib.request.urlopen(C+p))
NEG_A="worst quality, low quality, score_1, score_2, score_3, blurry, jpeg artifacts, sepia, text, speech bubble, watermark"
NEG_N="worst quality, low quality, bad anatomy, bad hands, extra limbs, fused bodies, text, watermark, speech bubble, signature"
def anima(pos,neg,seed,unet="anima-aesthetic-v1.1.safetensors",steps=30,cfg=4.5,w=1216,h=832):
    return {"1":{"class_type":"UNETLoader","inputs":{"unet_name":unet,"weight_dtype":"default"}},
    "2":{"class_type":"CLIPLoader","inputs":{"clip_name":"qwen_3_06b_base.safetensors","type":"stable_diffusion","device":"default"}},
    "3":{"class_type":"VAELoader","inputs":{"vae_name":"qwen_image_vae.safetensors"}},
    "4":{"class_type":"CLIPTextEncode","inputs":{"text":pos,"clip":["2",0]}},
    "5":{"class_type":"CLIPTextEncode","inputs":{"text":neg,"clip":["2",0]}},
    "6":{"class_type":"EmptyLatentImage","inputs":{"width":w,"height":h,"batch_size":1}},
    "7":{"class_type":"KSampler","inputs":{"model":["1",0],"positive":["4",0],"negative":["5",0],"latent_image":["6",0],"seed":seed,"steps":steps,"cfg":cfg,"sampler_name":"er_sde","scheduler":"simple","denoise":1}},
    "8":{"class_type":"VAEDecode","inputs":{"samples":["7",0],"vae":["3",0]}},
    "9":{"class_type":"SaveImage","inputs":{"images":["8",0],"filename_prefix":"cmp"}}}
def sdxl(pos,neg,seed,ck="NoobAI-XL-v1.1.safetensors",steps=28,cfg=5.0,w=1216,h=832):
    return {"1":{"class_type":"CheckpointLoaderSimple","inputs":{"ckpt_name":ck}},
    "4":{"class_type":"CLIPTextEncode","inputs":{"text":pos,"clip":["1",1]}},
    "5":{"class_type":"CLIPTextEncode","inputs":{"text":neg,"clip":["1",1]}},
    "6":{"class_type":"EmptyLatentImage","inputs":{"width":w,"height":h,"batch_size":1}},
    "7":{"class_type":"KSampler","inputs":{"model":["1",0],"positive":["4",0],"negative":["5",0],"latent_image":["6",0],"seed":seed,"steps":steps,"cfg":cfg,"sampler_name":"euler_ancestral","scheduler":"normal","denoise":1}},
    "8":{"class_type":"VAEDecode","inputs":{"samples":["7",0],"vae":["1",2]}},
    "9":{"class_type":"SaveImage","inputs":{"images":["8",0],"filename_prefix":"cmp"}}}
def run(wf,name):
    t=time.time(); pid=post("/prompt",{"prompt":wf})["prompt_id"]
    while True:
        h=get("/history/"+pid)
        if pid in h: break
        time.sleep(1)
    st=h[pid]["status"]
    if st.get("status_str")!="success": print(name,"FAIL",json.dumps(st)[:600]); return
    im=h[pid]["outputs"]["9"]["images"][0]
    d=urllib.request.urlopen(C+"/view?filename=%s&subfolder=%s&type=%s"%(im["filename"],im["subfolder"],im["type"])).read()
    open(OUT+"/"+name+".png","wb").write(d); print(name,"ok %.1fs"%(time.time()-t),flush=True)
if __name__=="__main__":
    sc=json.load(open(sys.argv[1])); which=sys.argv[2]
    for s in sc:
        for seed in (11,22):
            if which=="anima": run(anima(s["anima"],NEG_A,seed),"%s_anima11_s%d"%(s["id"],seed))
            else: run(sdxl(s["noob"],NEG_N,seed),"%s_noob_s%d"%(s["id"],seed))
