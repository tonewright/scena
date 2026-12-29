import type { Texture } from "../contract/texture.ts";

type Paint = CanvasRenderingContext2D;

function paint(size: number, draw: (ctx: Paint) => void): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(size / 1000, size / 1000);
  draw(ctx);
  return { width: size, height: size, data: new Uint8Array(ctx.getImageData(0, 0, size, size).data.buffer), format: "rgba8", srgb: true };
}

function eye(ctx: Paint) {
  const shape = (colour: string | CanvasGradient, path: string) => {
    ctx.fillStyle = colour;
    ctx.fill(new Path2D(path));
  };
  const oval = (colour: string | CanvasGradient, x: number, y: number, a: number, b: number) => {
    ctx.beginPath();
    ctx.ellipse(x, y, a, b, 0, 0, 2 * Math.PI);
    ctx.fillStyle = colour;
    ctx.fill();
  };
  const blush = ctx.createRadialGradient(738, 609, 8, 738, 609, 161);
  blush.addColorStop(0, "#ff827256");
  blush.addColorStop(1, "#ff7d7700");
  oval(blush, 738, 609, 180, 130);
  shape("#765274", "M565 444 Q688 381 801 431 Q710 401 570 453Z");
  shape("#c27681", "M576 519 Q672 442 797 495 Q693 456 576 519");
  const white = "M567 548 Q664 458 796 508 Q778 596 654 588 Q597 585 567 548";
  shape("#fffaff", white);
  ctx.save();
  ctx.clip(new Path2D(white));
  const iris = ctx.createLinearGradient(0, 495, 0, 589);
  for (const [stop, colour] of ["#1d173a", "#453057", "#935085", "#fb956d", "#ffda8b"].entries()) iris.addColorStop(stop / 4, colour);
  oval("#2c1a42", 674, 535, 61, 58);
  oval(iris, 674, 535, 56, 55);
  oval("#291838", 674, 530, 23, 36);
  oval("#48204866", 673, 488, 165, 42);
  oval("#fff1ac", 653, 574, 7, 3);
  oval("#fff", 705, 521, 14, 9);
  oval("#ffd6fa", 690, 532, 5, 3);
  oval("#fff", 635, 550, 5, 4);
  ctx.restore();
  shape("#412139", "M565 550 Q637 467 779 491 L841 465 L805 496 L834 492 L777 535 L785 514 Q684 468 565 550");
  shape("#301930", "M575 540 Q665 459 787 498 L813 478 L793 512 Q687 470 575 540");
  shape("#9d5359", "M623 583 Q725 602 784 547 L767 570 L783 567 Q722 603 623 583");
  shape("#e5908e", "M706 605 L718 589 L712 604 M733 606 L745 589 L739 604 M761 604 L776 587 L768 602");
}

/** Paint the face in front projection so both eyes follow the rounded cheeks. */
export function complexion(): Texture {
  return paint(2048, ctx => {
    ctx.fillStyle = "#ffe1df";
    ctx.fillRect(0, 0, 1000, 1000);
    ctx.save();
    ctx.translate(-64, -63);
    ctx.scale(1.11, 1.13);
    eye(ctx);
    ctx.restore();
    ctx.save();
    ctx.translate(1000, 0);
    ctx.scale(-1, 1);
    ctx.translate(-64, -63);
    ctx.scale(1.11, 1.13);
    eye(ctx);
    ctx.restore();
    ctx.fillStyle = "#bc725c";
    ctx.fill(new Path2D("M485 679 L511 674 L498 682Z"));
    ctx.fillStyle = "#f3a094";
    ctx.fill(new Path2D("M418 763 Q478 781 584 755 Q503 808 418 763"));
    ctx.fillStyle = "#7a354b";
    ctx.fill(new Path2D("M418 761 Q450 764 493 764 L484 768 Q446 769 418 761 M504 765 Q548 763 584 755 Q558 768 514 769"));
    ctx.fillStyle = "#fff8ef";
    ctx.fillRect(482, 781, 32, 3);
  });
}

/** Strands follow the length of each lock, with a broken highlight across them. */
export function strands(): Texture {
  return paint(512, ctx => {
    ctx.transform(0, 1, 1, 0, 0, 0);
    const base = ctx.createLinearGradient(0, 0, 0, 1000);
    for (const [at, colour] of ["#232750", "#515daa", "#7ee7ff", "#9dcdff", "#668fec", "#3645ae", "#9d83eb"].entries()) base.addColorStop(at / 6, colour);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1000, 1000);
    for (let i = 0; i < 95; i++) {
      const x = 403 + i * 3.02 + 3 * Math.sin(i * 5);
      const y = 225 + 107 * Math.sin(i * 0.13) + 35 * Math.cos(i * 6);
      ctx.fillStyle = i % 3 ? "#ebffff24" : "#18295319";
      ctx.fill(new Path2D(`M${x} 0 l-4 ${y} l7 ${780 - y} l3 ${y - 780}Z`));
    }
  });
}
