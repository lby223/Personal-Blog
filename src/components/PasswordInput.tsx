import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';

type PasswordInputProps = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
  wrapClassName?: string;
  toggleClassName?: string;
  showLabel?: string;
  hideLabel?: string;
  autoComplete?: string;
  required?: boolean;
};

export default function PasswordInput({
  id,
  value,
  onChange,
  className = 'wc-input',
  placeholder = '请输入密码',
  wrapClassName = 'wc-password-wrap',
  toggleClassName = 'wc-password-toggle',
  showLabel = '显示密码',
  hideLabel = '隐藏密码',
  autoComplete,
  required,
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const label = visible ? hideLabel : showLabel;

  return (
    <div className={wrapClassName}>
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        className={className}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        required={required}
        autoCapitalize="off"
        spellCheck={false}
      />
      <button
        type="button"
        className={toggleClassName}
        onClick={() => setVisible((v) => !v)}
        aria-label={label}
        aria-pressed={visible}
        title={label}
        tabIndex={-1}
      >
        {visible ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}
