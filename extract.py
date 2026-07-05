# -*- coding: utf-8 -*-
"""
Extrai todos os treinos da planilha FAST_GYM_3x_Semana (1).xlsx e gera dados.json.

Não altera nenhum valor da planilha (séries, repetições, descanso, esforço,
nomes de exercícios). Faz apenas leitura + reestruturação para JSON.

O parser é genérico (não usa números de linha fixos): ele reconhece o início
de um "dia de treino" pela linha de cabeçalho onde a coluna B == "Séries",
e a partir daí lê o aquecimento e os exercícios até encontrar uma linha em
branco.
"""

import json
import re
import unicodedata
from openpyxl import load_workbook

SRC = "FAST_GYM_3x_Semana (1).xlsx"
OUT = "dados.json"
OUT_JS = "dados.js"


def cell(ws, row, col):
    v = ws.cell(row=row, column=col).value
    if v is None:
        return ""
    if isinstance(v, float):
        if v.is_integer():
            return str(int(v))
        return str(v)
    return str(v).strip()


def slugify(text):
    nfkd = unicodedata.normalize("NFKD", text)
    ascii_text = nfkd.encode("ascii", "ignore").decode("ascii")
    ascii_text = re.sub(r"[^a-zA-Z0-9]+", "-", ascii_text).strip("-").lower()
    return ascii_text


def parse_week_sheet(ws, numero):
    max_row = ws.max_row
    max_col = ws.max_column

    programa = ""
    for c in range(1, max_col + 1):
        v = cell(ws, 1, c)
        if v:
            programa = v
            break

    creditos = cell(ws, 2, 1)

    bloco = ""
    instrucoes = ""
    for r in range(1, 6):
        for c in range(1, max_col + 1):
            v = cell(ws, r, c)
            if not v:
                continue
            m = re.match(r"^Semana\s+\d+\s*-\s*(Bloco\s*\d+)", v)
            if m:
                bloco = m.group(1)
            if v.startswith("Instruções:"):
                instrucoes = v[len("Instruções:"):].strip()

    dias = []
    dia_descanso_local = None
    r = 1
    while r <= max_row:
        col_a = cell(ws, r, 1)
        col_b = cell(ws, r, 2)

        if col_b == "Séries":
            # linha de cabeçalho de um dia de treino
            if " - " in col_a:
                nome, foco = col_a.split(" - ", 1)
            else:
                nome, foco = col_a, ""

            r += 1
            aquecimento = ""
            if cell(ws, r, 1) == "Aquecimento":
                aquecimento = cell(ws, r, 2)
                r += 1

            exercicios = []
            while r <= max_row and cell(ws, r, 1) != "":
                nome_ex = cell(ws, r, 1)
                series_raw = cell(ws, r, 2)
                repeticoes = cell(ws, r, 3)
                descanso = cell(ws, r, 4)
                esforco = cell(ws, r, 5)
                try:
                    series = int(float(series_raw))
                except ValueError:
                    series = series_raw
                tipo = "corrida" if nome_ex == "Esteira" else "forca"
                exercicios.append({
                    "tipo": tipo,
                    "nome": nome_ex,
                    "series": series,
                    "repeticoes": repeticoes,
                    "descanso": descanso,
                    "esforco": esforco,
                })
                r += 1

            dias.append({
                "id": slugify(nome),
                "nome": nome,
                "foco": foco,
                "aquecimento": aquecimento,
                "exercicios": exercicios,
            })
        elif col_b.startswith("Descanso ou"):
            if dia_descanso_local is None:
                dia_descanso_local = col_b
            r += 1
        else:
            r += 1

    return {
        "numero": numero,
        "bloco": bloco,
        "instrucoes": instrucoes,
        "dias": dias,
    }, programa, creditos, dia_descanso_local


def parse_pse(ws):
    pse = []
    for r in range(3, ws.max_row + 1):
        escala = cell(ws, r, 1)
        sensacao = cell(ws, r, 2)
        sinais = cell(ws, r, 3)
        if escala:
            pse.append({"escala": escala, "sensacao": sensacao, "sinais": sinais})
    return pse


def main():
    wb = load_workbook(SRC, data_only=True)

    week_sheet_names = [s for s in wb.sheetnames if re.match(r"^Semana \d+_Bloco", s)]
    week_sheet_names.sort(key=lambda s: int(re.match(r"^Semana (\d+)_", s).group(1)))

    semanas = []
    programa = ""
    creditos = ""
    dia_descanso = ""

    for sheet_name in week_sheet_names:
        ws = wb[sheet_name]
        numero = int(re.match(r"^Semana (\d+)_", sheet_name).group(1))
        semana, prog, cred, descanso_txt = parse_week_sheet(ws, numero)
        semanas.append(semana)
        if prog:
            programa = prog
        if cred:
            creditos = cred
        if descanso_txt and not dia_descanso:
            dia_descanso = descanso_txt

    pse = parse_pse(wb["PSE"]) if "PSE" in wb.sheetnames else []

    data = {
        "programa": programa,
        "creditos": creditos,
        "pse": pse,
        "diaDescanso": dia_descanso,
        "semanas": semanas,
    }

    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

    # dados.js: os mesmos dados, expostos como variável global.
    # Isso permite carregar via <script src="dados.js"> em vez de fetch(),
    # o que funciona mesmo abrindo o index.html direto (file://), onde o
    # navegador bloqueia fetch() de arquivos locais por política de CORS.
    with open(OUT_JS, "w", encoding="utf-8") as f:
        f.write("// Gerado automaticamente por extract.py — não editar à mão.\n")
        f.write("window.FASTGYM_DATA = ")
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write(";\n")

    # ---- resumo para conferência ----
    print("Semanas extraidas:", len(semanas))
    for s in semanas:
        dias_desc = ", ".join(d["nome"] for d in s["dias"])
        n_ex = sum(len(d["exercicios"]) for d in s["dias"])
        print(f"  Semana {s['numero']:>2} ({s['bloco']}): dias=[{dias_desc}] itens={n_ex}")


if __name__ == "__main__":
    main()
