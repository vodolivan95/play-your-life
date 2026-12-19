import rocket from '../assets/focus_rocket.webp';

export default function FocusGlass({ size = 38 }: { size?: number }) {
  return <img src={rocket} width={size} height={size} alt="" draggable={false} />;
}
