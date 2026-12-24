import type { StaticImageData } from "next/image";
import type { ResponsiveImage } from "@/components/picture";
import bridgeNight from "../_assets/bridge-night.webp";
import drawingDetail from "../_assets/drawing-detail.webp";
import hotelDay from "../_assets/hotel-day.webp";
import hotelNight from "../_assets/hotel-night.webp";

/** 展示页自带的占位图，不依赖数据库和存储。正式环境打不开展示页。 */
const sample = ({ src, width, height }: StaticImageData): ResponsiveImage => ({
  width,
  height,
  placeholder: null,
  avif: [],
  webp: [{ src, width }],
});

export const sampleImages = {
  bridgeNight: sample(bridgeNight),
  drawingDetail: sample(drawingDetail),
  hotelDay: sample(hotelDay),
  hotelNight: sample(hotelNight),
};
