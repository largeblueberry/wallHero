// 프로젝트 뼈대 확인용 임시 화면. 게임 코드는 이후 커밋에서 추가됩니다.
const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}

function draw(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  ctx.fillStyle = '#1a1a24';
  ctx.fillRect(0, 0, w, h);
  // 성벽 (하단)
  ctx.fillStyle = '#6b6b7a';
  ctx.fillRect(0, h * 0.82, w, h * 0.06);
  ctx.fillStyle = '#e8e8f0';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('wallHero', w / 2, h * 0.4);
}

window.addEventListener('resize', resize);
resize();
