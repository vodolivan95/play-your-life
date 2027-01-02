import { inAndroidApp } from '../androidBridge';
import { pickButtonDate } from '../datePicker';

type Props = {
  label: string;
  value: string;
  disabled?: boolean;
  onValueChange: (value: string) => void;
};

export default function DateField({label, value, disabled, onValueChange}: Props) {
  if (!inAndroidApp) {
    return <input type="date" aria-label={label} disabled={disabled} value={value}
      onChange={event => onValueChange(event.currentTarget.value)} />;
  }
  return <button type="button" className="pyl-date-trigger" aria-label={label}
    aria-haspopup="dialog" disabled={disabled}
    onClick={event => pickButtonDate(event.currentTarget, value, onValueChange)}>
    {value ? value.split('-').reverse().join('.') : 'Выбрать дату'}
  </button>;
}
