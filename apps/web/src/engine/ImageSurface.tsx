interface ImageSurfaceProps {
  url: string;
  alt: string;
}

export default function ImageSurface({ url, alt }: ImageSurfaceProps) {
  return (
    <div className="flex h-full min-h-[540px] w-full items-center justify-center bg-[#F8F7F4] p-2">
      <img
        src={url}
        alt={alt}
        className="max-h-[75vh] max-w-full rounded object-contain select-none"
        draggable={false}
      />
    </div>
  );
}
