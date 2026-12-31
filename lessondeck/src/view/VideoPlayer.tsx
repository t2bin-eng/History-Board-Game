import { ExternalLink, RotateCw, TriangleAlert, WifiOff } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { mediaAsset, type Asset, type StickerVideo } from "../doc/types";
import { autoplayUrl, videoLink } from "../doc/videoLink";
import { youtubeErrorMessage } from "../doc/youtube";
import { frameErrorMessage, onFrameError, useFrameHosts } from "../lib/webFrames";
import { onYouTubeError, postToYouTube, URL_ALLOW, urlSandbox, useOnline, YOUTUBE_ALLOW } from "./frameParts";

// 동영상 스티커의 재생기 (v0.82, SPEC 6장 "동영상 넣기"): 파일·영상 주소는 <video>, 영상 사이트는 그 사이트의 플레이어(iframe).
// 떠 있는 동안만 있고, 닫으면 사라져 소리도 멈춘다.

interface Props {
  video: StickerVideo;
  assets: Record<string, Asset>;
  title: string;
  /** 소리 파일이 재생되는 동안 보이는 그림 */
  poster?: string;
  /** 이 문서의 웹 주소 사이트들 (안드로이드 앱이 띄우기 거부 머리글을 처리할 목록) */
  frameUrls: string[];
}

const NONE: string[] = [];

export function VideoPlayer({ video, assets, title, poster, frameUrls }: Props) {
  const online = useOnline();
  const [tries, setTries] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const file = "asset" in video ? mediaAsset(assets, video.asset) : undefined;
  const link = useMemo(() => ("url" in video ? videoLink(video.url, window.location.origin) : null), [video]);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const hostsReady = useFrameHosts(link?.site === "page" ? frameUrls : NONE, link?.site === "page");

  useEffect(
    () =>
      onYouTubeError((source, code) => {
        if (frameRef.current?.contentWindow === source) setError(youtubeErrorMessage(code));
      }),
    [],
  );
  useEffect(() => {
    if (!link?.embed) return;
    const host = new URL(link.embed).hostname;
    return onFrameError((e) => {
      try {
        if (new URL(e.url).hostname === host) setError(frameErrorMessage(e));
      } catch {
        // 주소를 모르는 오류는 넘어간다
      }
    });
  }, [link]);

  const retry = () => {
    setError(null);
    setTries((n) => n + 1);
  };
  // 끊겼던 인터넷이 다시 연결되면 처음부터 다시 부른다
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current && link) retry();
    wasOnline.current = online;
  }, [online, link]);

  const openUrl = link?.url;
  const notice =
    "asset" in video && !file
      ? { icon: <TriangleAlert size={30} />, text: "원본 동영상을 찾을 수 없습니다. 드라이브 동기화가 끝난 뒤 다시 열어 주세요." }
      : "url" in video && !link
        ? { icon: <TriangleAlert size={30} />, text: "동영상 주소를 알아볼 수 없습니다." }
        : link && !online
          ? { icon: <WifiOff size={30} />, text: "인터넷에 있는 영상입니다. 인터넷에 연결되면 저절로 다시 불러옵니다." }
          : error
            ? { icon: <TriangleAlert size={30} />, text: error }
            : null;

  if (notice)
    return (
      <div className="video-notice">
        {notice.icon}
        <p>{notice.text}</p>
        {openUrl && (
          <div className="frame-actions">
            <button type="button" onClick={retry}>
              <RotateCw size={16} /> 다시 시도
            </button>
            <a href={openUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={16} /> {link?.site === "youtube" ? "YouTube에서 열기" : "브라우저에서 열기"}
            </a>
          </div>
        )}
      </div>
    );

  const src = file?.url ?? (link?.site === "file" ? link.url : null);
  if (src)
    return (
      <video
        key={tries}
        className="video-player"
        src={src}
        poster={poster}
        controls
        autoPlay
        playsInline
        controlsList="nodownload"
        onError={() => setError(file ? "이 기기에서 재생할 수 없는 동영상 형식입니다." : "영상 파일을 불러오지 못했습니다. 주소가 바뀌었거나 사이트가 막았을 수 있습니다.")}
      />
    );
  if (!link?.embed || !hostsReady) return null;
  const youtube = link.site === "youtube";
  return (
    <iframe
      key={tries}
      ref={frameRef}
      className="video-player"
      title={title}
      src={autoplayUrl(link)}
      sandbox={link.site === "page" ? urlSandbox(link.url) : undefined}
      allow={youtube ? YOUTUBE_ALLOW : URL_ALLOW}
      allowFullScreen
      // 유튜브는 출처 정보(Referer)가 없으면 재생을 막는다(오류 153)
      referrerPolicy="strict-origin-when-cross-origin"
      onLoad={(e) => youtube && postToYouTube(e.currentTarget, "video-sticker", { event: "listening" })}
    />
  );
}
