<div className="study-quiz-options">
                        {((item.options ?? []) as Array<string | { text?: string; label?: string }>).map(
                          (rawOption, optionIndex) => {
                            const option =
                              typeof rawOption === "string"
                                ? rawOption
                                : rawOption?.text ?? rawOption?.label ?? ""
                            const optionId = `quiz-${key}-${optionIndex}`
                            return (
                              <label
                                className="study-quiz-option"
                                htmlFor={optionId}
                                key={`${option}-${optionIndex}`}
                              >
                                <input
                                  id={optionId}
                                  type="radio"
                                  name={`quiz-${key}`}
                                  value={option}
                                  checked={quizSelections[key] === option}
                                  onChange={() =>
                                    setQuizSelections((current) => ({ ...current, [key]: option }))
                                  }
                                  disabled={Boolean(feedback)}
                                />
                                <span>{option}</span>
                              </label>
                            )
                          }
                        )}
                      </div>
                      {feedback ? (
                        <div
                          className={`study-quiz-feedback ${feedback.isCorrect ? "is-correct" : "is-incorrect"}`}
                          role="status"
                        >
                          <strong>{feedback.isCorrect ? "Correct" : "Not quite"}</strong>
                          <span>Correct answer: {feedback.correctAnswer}</span>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void submitAttempt(item)}
                          disabled={!quizSelections[key] || attemptingQuizId !== null}
                        >
                          {attemptingQuizId === key ? (
                            <Spinner data-icon="inline-start" />
                          ) : (
                            <Check data-icon="inline-start" />
                          )}
                          Submit Answer
                        </Button>
                      )}