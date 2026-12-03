import { describe, expect, it } from 'vitest';
import {
  firstName,
  formatDate,
  formatDateTime,
  formatPercent,
  maskCpf,
  maskPhoneBr,
  parseTstzrange,
  phoneToE164,
  unmaskDigits,
} from './format';

describe('maskCpf', () => {
  it('formata um CPF completo', () => {
    expect(maskCpf('12345678901')).toBe('123.456.789-01');
  });

  it('ignora caracteres que não são dígitos e corta em 11 dígitos', () => {
    expect(maskCpf('123.456.789-0199')).toBe('123.456.789-01');
  });
});

describe('unmaskDigits', () => {
  it('remove tudo que não é dígito', () => {
    expect(unmaskDigits('(11) 98765-4321')).toBe('11987654321');
  });
});

describe('maskPhoneBr', () => {
  it('formata celular com 11 dígitos', () => {
    expect(maskPhoneBr('11987654321')).toBe('(11) 98765-4321');
  });

  it('formata telefone fixo com 10 dígitos', () => {
    expect(maskPhoneBr('1132345678')).toBe('(11) 3234-5678');
  });
});

describe('phoneToE164', () => {
  it('adiciona +55 a números brasileiros sem DDI', () => {
    expect(phoneToE164('(11) 98765-4321')).toBe('+5511987654321');
  });

  it('mantém números que já têm o DDI 55', () => {
    expect(phoneToE164('5511987654321')).toBe('+5511987654321');
  });
});

describe('formatPercent', () => {
  it('converte fração em porcentagem', () => {
    expect(formatPercent(0.256, 1)).toBe('25.6%');
    expect(formatPercent(1)).toBe('100%');
  });

  it('mostra traço para valores vazios', () => {
    expect(formatPercent(null)).toBe('—');
    expect(formatPercent(undefined)).toBe('—');
    expect(formatPercent(Number.NaN)).toBe('—');
  });
});

describe('formatDate e formatDateTime', () => {
  it('formata data por extenso em português', () => {
    expect(formatDate('2026-10-16')).toBe('16 de outubro de 2026');
  });

  it('formata data e hora', () => {
    expect(formatDateTime('2026-10-16T19:00:00')).toBe('16/10/2026 às 19:00');
  });
});

describe('parseTstzrange', () => {
  it('converte o intervalo do Postgres em ISO', () => {
    expect(parseTstzrange('["2026-10-16 19:00:00+00","2026-10-16 20:00:00+00")')).toEqual({
      start: '2026-10-16T19:00:00+00:00',
      end: '2026-10-16T20:00:00+00:00',
    });
  });

  it('retorna null para entradas vazias ou inválidas', () => {
    expect(parseTstzrange(null)).toBeNull();
    expect(parseTstzrange('')).toBeNull();
    expect(parseTstzrange('texto qualquer')).toBeNull();
  });
});

describe('firstName', () => {
  it('pega o primeiro nome', () => {
    expect(firstName('  Maria Silva Souza ')).toBe('Maria');
  });

  it('mostra traço quando não há nome', () => {
    expect(firstName(null)).toBe('—');
    expect(firstName('')).toBe('—');
  });
});
