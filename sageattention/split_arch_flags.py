"""SageAttention setup.py 를 고쳐 확장 모듈마다 맞는 GPU 세대만 컴파일하게 한다.

원본 setup.py 는 TORCH_CUDA_ARCH_LIST 의 모든 세대(-gencode)를 모든 확장에 똑같이 넣는다.
그래서 여러 세대를 한 번에 빌드하면 H100 전용 커널(_qattn_sm90, wgmma/TMA 사용)을
sm_80/86/89/120 용으로도 컴파일하려다 ptxas 에서 실패한다.

  _qattn_sm80 : 전부            (sm80 커널은 모든 세대에서 돌아감)
  _qattn_sm89 : 89, 90a, 120    (FP8 mma 는 sm89 이상)
  _qattn_sm90 : 90a 만
  _fused      : 전부

사용법: python3 split_arch_flags.py <SageAttention 폴더>/setup.py
"""
import re
import sys
from pathlib import Path

HELPER = '''
    def _only_archs(flags, allowed):  # [runpod] 확장별 GPU 세대 제한
        out, i = [], 0
        while i < len(flags):
            if flags[i] == "-gencode" and i + 1 < len(flags):
                num = flags[i + 1].split("code=")[-1].split("_")[-1]
                if num in allowed:
                    out += flags[i:i + 2]
                i += 2
                continue
            out.append(flags[i])
            i += 1
        return out

    # Fused kernels and QAttn variants
'''

LIMITS = {
    "sageattention._qattn_sm89": '{"89", "90a", "120"}',
    "sageattention._qattn_sm90": '{"90a"}',
}


def main() -> int:
    path = Path(sys.argv[1])
    text = path.read_text(encoding="utf-8")
    if "_only_archs" in text:
        print("[split_arch_flags] 이미 적용됨")
        return 0
    anchor = "\n    # Fused kernels and QAttn variants\n"
    if text.count(anchor) != 1:
        print("[split_arch_flags] 기준 문장을 찾지 못함", file=sys.stderr)
        return 1
    text = text.replace(anchor, HELPER, 1)
    for name, allowed in LIMITS.items():
        pattern = re.compile(
            r'(name="' + re.escape(name) + r'".*?"nvcc": )NVCC_FLAGS\}', re.S)
        text, count = pattern.subn(r"\g<1>_only_archs(NVCC_FLAGS, " + allowed + ")}", text, count=1)
        if count != 1:
            print(f"[split_arch_flags] {name} 를 찾지 못함", file=sys.stderr)
            return 1
    path.write_text(text, encoding="utf-8")
    print("[split_arch_flags] 적용: _qattn_sm89 → 89/90a/120, _qattn_sm90 → 90a")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
