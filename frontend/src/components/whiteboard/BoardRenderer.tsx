import React, { useEffect, useState } from "react";
import { Arrow, Circle, Group, Image as KonvaImage, Line, Rect, RegularPolygon, Text as KonvaText } from "react-konva";
import type { CanvasObject } from "@/components/whiteboard/studioTypes";

// Read-only Konva rendering of board objects, used by the student live view.
// Mirrors how MagicBoardPage draws each object kind, without any editing handlers.

const ReadOnlyImage: React.FC<{ obj: Extract<CanvasObject, { kind: "image" }>; src: string }> = ({ obj, src }) => {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!src) return;
    const el = new window.Image();
    el.crossOrigin = "anonymous";
    el.onload = () => setImg(el);
    el.src = src;
  }, [src]);
  if (!img) return null;
  return (
    <KonvaImage
      image={img}
      x={obj.x}
      y={obj.y}
      width={obj.width}
      height={obj.height}
      rotation={obj.rotation ?? 0}
      listening={false}
    />
  );
};

export const BoardObject: React.FC<{ obj: CanvasObject; assets?: Record<string, string> }> = ({ obj, assets }) => {
  if (obj.kind === "stroke") {
    const isGlow = obj.magicEffect === "glow";
    const isRainbow = obj.magicEffect === "rainbow";
    return (
      <Line
        points={obj.points}
        stroke={isRainbow ? undefined : obj.color}
        strokeLinearGradientStartPoint={isRainbow ? { x: obj.points[0] ?? 0, y: obj.points[1] ?? 0 } : undefined}
        strokeLinearGradientEndPoint={
          isRainbow
            ? { x: obj.points[obj.points.length - 2] ?? 200, y: obj.points[obj.points.length - 1] ?? 200 }
            : undefined
        }
        strokeLinearGradientColorStops={
          isRainbow ? [0, "#6d4df2", 0.25, "#3b82f6", 0.5, "#10b981", 0.75, "#f59e0b", 1, "#ec4899"] : undefined
        }
        shadowColor={isGlow ? obj.color : undefined}
        shadowBlur={isGlow ? 18 : 0}
        shadowOpacity={isGlow ? 0.85 : 0}
        strokeWidth={obj.strokeWidth}
        opacity={obj.opacity}
        dash={obj.dash}
        tension={0.4}
        lineCap="round"
        lineJoin="round"
        x={obj.x ?? 0}
        y={obj.y ?? 0}
        rotation={obj.rotation ?? 0}
        globalCompositeOperation={obj.tool === "eraser" ? "destination-out" : "source-over"}
        listening={false}
      />
    );
  }
  if (obj.kind === "shape") {
    const common = {
      x: obj.x,
      y: obj.y,
      rotation: obj.rotation ?? 0,
      stroke: obj.stroke,
      strokeWidth: obj.strokeWidth,
      listening: false,
    };
    if (obj.shapeType === "rect") return <Rect {...common} width={obj.width} height={obj.height} cornerRadius={10} />;
    if (obj.shapeType === "circle") return <Circle {...common} radius={obj.width / 2} />;
    if (obj.shapeType === "triangle") return <RegularPolygon {...common} sides={3} radius={obj.width / 2} />;
    if (obj.shapeType === "line") return <Line {...common} points={[0, 0, obj.width, obj.height]} lineCap="round" />;
    return <Arrow {...common} points={[0, 0, obj.width, obj.height]} fill={obj.stroke} />;
  }
  if (obj.kind === "text") {
    return (
      <KonvaText
        x={obj.x}
        y={obj.y}
        rotation={obj.rotation ?? 0}
        text={obj.text}
        fontSize={obj.fontSize}
        fontFamily={obj.fontFamily ?? "Inter, sans-serif"}
        fontStyle={obj.fontStyle}
        fill={obj.fill}
        listening={false}
      />
    );
  }
  if (obj.kind === "sticky") {
    return (
      <Group x={obj.x} y={obj.y} rotation={obj.rotation ?? 0} listening={false}>
        <Rect width={obj.width} height={obj.height} fill={obj.bgColor} cornerRadius={12} shadowBlur={10} shadowOpacity={0.12} />
        <KonvaText text={obj.text} x={14} y={14} width={obj.width - 28} fontSize={15} lineHeight={1.35} fill="#0F172A" />
      </Group>
    );
  }
  if (obj.kind === "image") {
    return <ReadOnlyImage obj={obj} src={obj.src || assets?.[obj.id] || ""} />;
  }
  return null;
};
