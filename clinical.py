"""Regras clínicas de classificação da glicemia do Sugar Control.

Fonte única das faixas, rótulos médicos, severidades e cores usados pela
versão Flet. A versão Electron/API deve espelhar exatamente estas definições
numa fase seguinte, para as duas implementações classificarem da mesma forma.

Uma escala é definida por 8 limites (fronteiras) crescentes, que dividem os
valores em 9 faixas:

    faixa 0:            valor <  b1
    faixa 1:        b1 <= valor <  b2
    faixa 2:        b2 <= valor <  b3
    faixa 3:        b3 <= valor <  b4
    faixa 4:        b4 <= valor <= b5   (Normoglicemia / No alvo, inclusiva)
    faixa 5:        b5 <  valor <= b6
    faixa 6:        b6 <  valor <= b7
    faixa 7:        b7 <  valor <= b8
    faixa 8:        b8 <  valor

Assim não há buracos nem sobreposições e cada valor cai numa só faixa.
"""

GLUCOSE_MIN = 20
GLUCOSE_MAX = 600

# Ordem fixa das faixas: (chave, rótulo médico, severidade, cor)
BAND_DEFINITIONS = (
    ("hypoglycemia_extreme", "Hipoglicemia extrema", "Extremo", "#7f1d1d"),
    ("hypoglycemia_severe", "Hipoglicemia grave", "Grave", "#dc2626"),
    ("hypoglycemia_moderate", "Hipoglicemia moderada", "Crítico", "#ea580c"),
    ("hypoglycemia_alert", "Alerta de hipoglicemia", "Alerta", "#ca8a04"),
    ("normoglycemia", "Normoglicemia / No alvo", "Ideal", "#16a34a"),
    ("hyperglycemia_mild", "Hiperglicemia leve", "Alerta", "#ca8a04"),
    ("hyperglycemia_moderate", "Hiperglicemia moderada", "Crítico", "#ea580c"),
    ("hyperglycemia_severe", "Hiperglicemia grave", "Grave", "#dc2626"),
    ("hyperglycemia_extreme", "Hiperglicemia extrema", "Extremo", "#7f1d1d"),
)

BAND_COUNT = len(BAND_DEFINITIONS)
BOUNDARY_COUNT = BAND_COUNT - 1

# Escala padrão médica fixa (Ideal 70–110). Não editável nem excluível.
STANDARD_SCALE_NAME = "Padrão médica"
STANDARD_BOUNDS = (40, 50, 60, 70, 110, 140, 200, 300)

# Personalização de Carlos: base inicial das escalas personalizáveis
# (Ideal 80–130). É a primeira escala personalizável e a ativa por omissão.
BASE_CUSTOM_SCALE_NAME = "Personalizada — base inicial"
BASE_CUSTOM_BOUNDS = (40, 50, 70, 80, 130, 200, 300, 350)


def validate_bounds(bounds):
    """Valida os 8 limites de uma escala e devolve-os como tuplo de int.

    Levanta ValueError com mensagem em português se os limites não forem
    8 números inteiros estritamente crescentes dentro da faixa válida.
    """
    if bounds is None:
        raise ValueError("Informe os limites da escala.")
    try:
        values = list(bounds)
    except TypeError:
        raise ValueError("Os limites da escala devem ser uma lista de números.")
    if len(values) != BOUNDARY_COUNT:
        raise ValueError(
            f"A escala precisa de {BOUNDARY_COUNT} limites; "
            f"foram informados {len(values)}."
        )
    result = []
    for value in values:
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError(f"Limite inválido: {value!r}. Informe números inteiros.")
        if int(value) != value:
            raise ValueError(f"Limite inválido: {value}. Informe números inteiros.")
        result.append(int(value))
    for value in result:
        if value < GLUCOSE_MIN or value > GLUCOSE_MAX:
            raise ValueError(
                f"Limite fora da faixa válida ({GLUCOSE_MIN}–{GLUCOSE_MAX} mg/dL): {value}."
            )
    for previous, current in zip(result, result[1:]):
        if current <= previous:
            raise ValueError(
                "Os limites devem ser estritamente crescentes, sem buracos "
                f"nem sobreposições ({previous} seguido de {current})."
            )
    return tuple(result)


def band_index_for(glucose, bounds):
    """Índice (0–8) da faixa de um valor de glicemia numa escala."""
    bounds = validate_bounds(bounds)
    value = float(glucose)
    if value < bounds[0]:
        return 0
    if value < bounds[1]:
        return 1
    if value < bounds[2]:
        return 2
    if value < bounds[3]:
        return 3
    if value <= bounds[4]:
        return 4
    if value <= bounds[5]:
        return 5
    if value <= bounds[6]:
        return 6
    if value <= bounds[7]:
        return 7
    return 8


def format_band_range(bounds, index):
    """Texto do intervalo de uma faixa, ex.: '< 40', '70–110', '> 350'."""
    bounds = validate_bounds(bounds)
    if index == 0:
        return f"< {bounds[0]}"
    if index in (1, 2, 3):
        return f"{bounds[index - 1]}–<{bounds[index]}"
    if index == 4:
        return f"{bounds[3]}–{bounds[4]}"
    if index in (5, 6, 7):
        return f">{bounds[index - 1]}–{bounds[index]}"
    return f"> {bounds[7]}"


def describe_bands(bounds):
    """Lista das 9 faixas de uma escala, com rótulo, severidade, cor e intervalo."""
    bounds = validate_bounds(bounds)
    bands = []
    for index, (key, label, severity, color) in enumerate(BAND_DEFINITIONS):
        bands.append({
            "index": index,
            "key": key,
            "label": label,
            "severity": severity,
            "color": color,
            "range": format_band_range(bounds, index),
        })
    return bands


def classify(glucose, bounds):
    """Classifica um valor de glicemia: devolve a faixa completa."""
    index = band_index_for(glucose, bounds)
    return describe_bands(bounds)[index]
